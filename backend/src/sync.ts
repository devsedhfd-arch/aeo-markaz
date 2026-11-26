import { DATA_TABLES, HEAD_READABLE_MASTER, HEAD_WRITABLE, LIMITS, MASTER_TABLES } from './config';
import { ApiError, Op, Session } from './types';
import { requireApproved } from './devices';
import { getSheet, openSchool, provisionSchool, readRegistry, SchoolEntry } from './store';

const isTable = (t: string) => DATA_TABLES.indexOf(t) >= 0;
const isMaster = (t: string) => (MASTER_TABLES as readonly string[]).indexOf(t) >= 0;
const emisOf = (key: string) => key.split('|')[0];

function validate(s: Session, op: Op) {
  if (!op || typeof op.opId !== 'string' || !isTable(op.table) || typeof op.key !== 'string' ||
      (op.op !== 'upsert' && op.op !== 'delete') || typeof op.updatedAt !== 'number') {
    throw new ApiError('bad', 'Malformed operation');
  }
  if (op.op === 'upsert' && JSON.stringify(op.data ?? null).length > LIMITS.maxRecordChars) throw new ApiError('toolarge', 'Record too large');
  if (!isMaster(op.table) && !/^\d{8}\|/.test(op.key)) throw new ApiError('bad', 'Key must start with the 8-digit school code and |');
  if (s.role === 'head') {
    if (HEAD_WRITABLE.indexOf(op.table) < 0) throw new ApiError('forbidden', 'Not allowed: ' + op.table);
    if (!s.emis || op.key.indexOf(s.emis + '|') !== 0) throw new ApiError('forbidden', 'Not your school');
    if (op.table === 'CheckIns' && op.op === 'upsert') requireApproved(s, (op.data as { deviceId?: unknown } | null)?.deviceId);
  }
}

const toRow = (o: Op, now: number) => [o.table, o.key, o.updatedAt, o.op === 'delete' ? 1 : 0, o.opId, now,
  o.op === 'delete' ? '' : JSON.stringify(o.data ?? null)];

/** Appends rows to a Log tab, skipping any whose opId is already in the last rows (a retried batch). Returns the new last row. */
function appendLog(sh: GoogleAppsScript.Spreadsheet.Sheet, ops: Op[], now: number): { added: number; last: number } {
  const last = sh.getLastRow();
  const tailN = Math.min(LIMITS.dedupeTailRows, last - 1);
  const seen: Record<string, boolean> = {};
  if (tailN > 0) sh.getRange(last - tailN + 1, 5, tailN, 1).getValues().forEach((r) => (seen[String(r[0])] = true));
  const rows = ops.filter((o) => !seen[o.opId]).map((o) => toRow(o, now));
  if (rows.length) sh.getRange(last + 1, 1, rows.length, 7).setValues(rows);
  return { added: rows.length, last: last + rows.length };
}

/**
 * Applies a batch. Records are appended to a log and the newest write per key wins when read, so a retried batch
 * or a double tap can never make a second copy of a record. Each school has its own workbook, so a slow or large
 * school never delays another one. Only the final append runs inside a short lock.
 */
export function push(s: Session, ops: Op[]) {
  if (!Array.isArray(ops) || ops.length === 0) return { applied: [], stale: [], rows: {} };
  if (ops.length > LIMITS.maxOpsPerPush) throw new ApiError('bad', 'Too many operations in one push');
  ops.forEach((o) => validate(s, o));

  // Only the newest write for a key inside this batch is stored; the older one counts as applied.
  const newest: Record<string, Op> = {};
  ops.forEach((o) => { const k = o.table + '\u0000' + o.key; if (!newest[k] || o.updatedAt >= newest[k].updatedAt) newest[k] = o; });
  const keep = ops.filter((o) => newest[o.table + '\u0000' + o.key] === o);

  // Group by destination: the master log, or one school workbook.
  const groups: Record<string, Op[]> = {};
  keep.forEach((o) => { const d = isMaster(o.table) ? 'master' : emisOf(o.key); (groups[d] = groups[d] || []).push(o); });

  // Open (and, for the AEO, create) workbooks before taking the lock, because opening is the slow part.
  const reg = readRegistry();
  const targets: Array<{ dest: string; sh: GoogleAppsScript.Spreadsheet.Sheet; entry?: SchoolEntry; ops: Op[] }> = [];
  for (const dest of Object.keys(groups)) {
    if (dest === 'master') { targets.push({ dest, sh: getSheet('Log'), ops: groups[dest] }); continue; }
    let entry = reg.find((e) => e.emis === dest);
    if (!entry) {
      if (s.role !== 'aeo') throw new ApiError('setup', 'This school is not set up yet. Tell your AEO.');
      entry = withLock(() => provisionSchool(dest, ''));
    }
    targets.push({ dest, sh: openSchool(entry), entry, ops: groups[dest] });
  }

  const rowsNow: Record<string, number> = {};
  withLock(() => {
    const now = Date.now();
    for (const t of targets) {
      const r = appendLog(t.sh, t.ops, now);
      rowsNow[t.dest] = r.last;
      if (t.entry) getSheet('Registry').getRange(t.entry.row, 4, 1, 2).setValues([[r.last, now]]);
    }
  });
  return { applied: ops.map((o) => o.opId), stale: [] as string[], rows: rowsNow };
}

function withLock<T>(fn: () => T): T {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(LIMITS.lockWaitMs)) throw new ApiError('busy', 'Server busy, retry');
  try { return fn(); } finally { lock.releaseLock(); }
}

interface Change { table: string; key: string; updatedAt: number; deleted: boolean; data: unknown }

/**
 * Returns log rows after each cursor. A cursor is the last row number already received for one workbook
 * ("master" or a school code). An idle pull costs one read of the registry. A head only receives their own school
 * plus the requests sent to schools.
 */
export function pull(s: Session, cursors: Record<string, number>) {
  const cur: Record<string, number> = {};
  const out: Change[] = [];
  let budget = LIMITS.maxPullRows, more = false;

  const readLog = (dest: string, sh: GoogleAppsScript.Spreadsheet.Sheet, upto: number, only?: readonly string[]) => {
    let from = Math.max(1, Number(cursors && cursors[dest]) || 1);
    cur[dest] = from;
    if (upto <= from) return;
    const n = Math.min(upto - from, budget);
    if (n <= 0) { more = true; return; }
    sh.getRange(from + 1, 1, n, 7).getValues().forEach((r) => {
      const table = String(r[0]);
      if (only && only.indexOf(table) < 0) return;
      out.push({ table, key: String(r[1]), updatedAt: Number(r[2]), deleted: Number(r[3]) === 1, data: r[6] ? JSON.parse(String(r[6])) : null });
    });
    budget -= n; cur[dest] = from + n;
    if (from + n < upto) more = true;
  };

  const reg = readRegistry().filter((e) => s.role === 'aeo' || e.emis === s.emis);
  for (const e of reg) {
    if (e.rows <= (Number(cursors && cursors[e.emis]) || 1)) { cur[e.emis] = Number(cursors && cursors[e.emis]) || 1; continue; }
    if (budget <= 0) { more = true; cur[e.emis] = Number(cursors && cursors[e.emis]) || 1; continue; }
    readLog(e.emis, openSchool(e), e.rows);
  }
  const m = getSheet('Log');
  readLog('master', m, m.getLastRow(), s.role === 'aeo' ? undefined : HEAD_READABLE_MASTER);
  return { changes: out, cursors: cur, more };
}
