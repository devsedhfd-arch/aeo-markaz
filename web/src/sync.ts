import { call, ApiFailure, sessionOf } from './api';
import { friendly } from './messages';
import { db, getMeta, setMeta } from './db';

export interface Conn { url: string; token: string }
export interface SyncReport { pushed: number; photos: number; pulled: number; dropped: number; ms: number; error?: string }

/** A refusal that retrying will never fix. The item is dropped so it cannot block the queue. */
const PERMANENT = new Set(['bad', 'forbidden', 'toolarge']);

const BATCH = 50;

export async function queueRecord(emis: string, table: string, key: string, data: unknown) {
  const updatedAt = Date.now();
  const fullKey = `${emis}|${key}`;
  await db.records.put({ id: `${table}/${fullKey}`, table, key: fullKey, data, updatedAt, deleted: false });
  await db.outbox.add({ kind: 'op', createdAt: updatedAt, tries: 0,
    op: { opId: crypto.randomUUID(), table, key: fullKey, op: 'upsert', data, updatedAt } });
}

export async function queueDelete(emis: string, table: string, key: string) {
  const updatedAt = Date.now();
  const fullKey = `${emis}|${key}`;
  await db.records.put({ id: `${table}/${fullKey}`, table, key: fullKey, data: null, updatedAt, deleted: true });
  await db.outbox.add({ kind: 'op', createdAt: updatedAt, tries: 0,
    op: { opId: crypto.randomUUID(), table, key: fullKey, op: 'delete', updatedAt } });
}

export async function queuePhoto(emis: string, blob: Blob, extra: { purpose?: string; deviceId?: string } = {}): Promise<string> {
  const data = await blobToBase64(blob);
  const photoId = 'p' + crypto.randomUUID().replace(/-/g, '').slice(0, 24);
  await db.outbox.add({ kind: 'photo', createdAt: Date.now(), tries: 0,
    photo: { emis, photoId, mime: blob.type || 'image/jpeg', data, ...extra } });
  return photoId;
}

/** Sends the outbox in order, then pulls changes. Safe to call repeatedly; a failed item stays queued. */
export async function syncNow(c: Conn): Promise<SyncReport> {
  const t0 = performance.now();
  const rep: SyncReport = { pushed: 0, photos: 0, pulled: 0, dropped: 0, ms: 0 };
  try {
    // A read-only (DMO) login never sends anything; it only pulls.
    const readOnly = !!sessionOf(c.token)?.ro;
    for (;;) {
      if (readOnly) break;
      const ops = await db.outbox.where('kind').equals('op').limit(BATCH).toArray();
      if (!ops.length) break;
      try {
        await call(c.url, { action: 'sync.push', token: c.token, ops: ops.map((o) => o.op) });
        rep.pushed += ops.length;
      } catch (e) {
        if (!(e instanceof ApiFailure) || !PERMANENT.has(e.code)) throw e;
        rep.dropped += ops.length;
      }
      await db.outbox.bulkDelete(ops.map((o) => o.id!));
    }
    for (;;) {
      if (readOnly) break;
      const p = await db.outbox.where('kind').equals('photo').first();
      if (!p) break;
      try {
        await call(c.url, { action: 'photo.upload', token: c.token, ...p.photo });
        rep.photos++;
      } catch (e) {
        if (!(e instanceof ApiFailure) || !PERMANENT.has(e.code)) throw e;
        rep.dropped++;
      }
      await db.outbox.delete(p.id!);
    }
    // Pull in pages. The cursor says, for each workbook, the last row already received.
    let cursors = await getMeta<Record<string, number>>('cursors', {});
    for (let page = 0; page < 50; page++) {
      const r = await call<{ changes: any[]; cursors: Record<string, number>; more: boolean }>(c.url, { action: 'sync.pull', token: c.token, cursors });
      for (const ch of r.changes) {
        const id = `${ch.table}/${ch.key}`;
        const local = await db.records.get(id);
        if (local && local.updatedAt > ch.updatedAt) continue; // the newest write per key wins
        await db.records.put({ id, table: ch.table, key: ch.key, data: ch.data, updatedAt: ch.updatedAt, deleted: ch.deleted });
      }
      cursors = r.cursors; await setMeta('cursors', cursors);
      rep.pulled += r.changes.length;
      if (!r.more) break;
    }
  } catch (e) {
    rep.error = friendly(e);
  }
  rep.ms = Math.round(performance.now() - t0);
  return rep;
}

function blobToBase64(b: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1] ?? '');
    r.onerror = () => rej(r.error);
    r.readAsDataURL(b);
  });
}

/** Shrinks a phone photo to a JPEG of at most 1280 px before it is queued. */
export async function compressImage(file: File, maxSide = 1280, quality = 0.7): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas');
  cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
  cv.getContext('2d')!.drawImage(bmp, 0, 0, cv.width, cv.height);
  return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('compress failed'))), 'image/jpeg', quality));
}
