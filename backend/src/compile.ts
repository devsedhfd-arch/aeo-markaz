import { getSheet, openSchool, readRegistry, resetOpened } from './store';

interface Latest { updatedAt: number; deleted: boolean; data: any }

/**
 * Copies a short summary of every school into the master Summary tab, and corrects the row counts in the Registry.
 * Runs on a timer and when the AEO taps Refresh. Reading is safe to repeat; nothing in the school workbooks changes.
 */
export function compileMaster(force = false) {
  resetOpened();
  const reg = readRegistry();
  const out: unknown[][] = [];
  const regSheet = getSheet('Registry');
  // Rows already in the Summary. A school whose log has not grown since then is left as it is, so an idle timer costs almost nothing.
  const sumSheet = getSheet('Summary');
  const prevRows = sumSheet.getLastRow() > 1 ? sumSheet.getRange(2, 1, sumSheet.getLastRow() - 1, 11).getValues() : [];
  const prevByEmis: Record<string, unknown[]> = {};
  prevRows.forEach((r) => (prevByEmis[String(r[0])] = r));
  let rebuilt = 0;
  for (const e of reg) {
    const old = prevByEmis[e.emis];
    if (!force && old && Number(old[10]) === e.rows) { out.push(old); continue; }
    rebuilt++;
    const sh = openSchool(e);
    const last = sh.getLastRow();
    const latest: Record<string, Latest> = {};
    if (last > 1) {
      sh.getRange(2, 1, last - 1, 7).getValues().forEach((r) => {
        const k = r[0] + '\u0000' + r[1];
        const at = Number(r[2]);
        if (!latest[k] || at >= latest[k].updatedAt) latest[k] = { updatedAt: at, deleted: Number(r[3]) === 1, data: r[6] ? JSON.parse(String(r[6])) : null };
      });
    }
    const profile = latest['Schools\u0000' + e.emis + '|profile'];
    const pd = profile && !profile.deleted ? profile.data : null;
    const students = pd ? (pd.enrolment || []).reduce((a: number, c: any) => a + (Number(c.total) || 0), 0) : '';
    const filled = pd ? (pd.teachingPosts || []).reduce((a: number, p: any) => a + (Number(p.filledMale) || 0) + (Number(p.filledFemale) || 0), 0) : '';
    const sanc = pd ? (pd.teachingPosts || []).reduce((a: number, p: any) => a + (Number(p.sanctioned) || 0), 0) : '';
    let day = '', working: number | string = '', present: number | string = '', absent: number | string = '';
    for (const k of Object.keys(latest)) {
      const [table, key] = k.split('\u0000');
      if (table !== 'StaffPresence' || latest[k].deleted) continue;
      const d = key.split('|')[1] || '';
      if (d > day) { day = d; const v = latest[k].data || {}; working = Number(v.working) || 0; present = Number(v.present) || 0; absent = (v.absent || []).length; }
    }
    const name = (pd && pd.basic && pd.basic.name) || e.name;
    out.push([e.emis, name, students, filled, sanc, day, working, present, absent, new Date().toISOString(), last]);
    regSheet.getRange(e.row, 2, 1, 1).setValue(name);
    regSheet.getRange(e.row, 4, 1, 1).setValue(last);
  }
  if (!force && rebuilt === 0 && out.length === prevRows.length) return { schools: out.length, rebuilt: 0 };
  const sum = sumSheet;
  const prev = sum.getLastRow();
  if (prev > 1) sum.getRange(2, 1, prev - 1, 11).setValues(Array.from({ length: prev - 1 }, () => Array(11).fill('')));
  if (out.length) sum.getRange(2, 1, out.length, 11).setValues(out);
  return { schools: out.length, rebuilt };
}

/** Creates the 10-minute timer once. Running it again replaces the old timer instead of adding another. */
export function installTriggers() {
  ScriptApp.getProjectTriggers().forEach((t) => { if (t.getHandlerFunction() === 'compileMaster') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('compileMaster').timeBased().everyMinutes(10).create();
  return { installed: true };
}
