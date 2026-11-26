import { createHmac, createHash, randomUUID } from 'node:crypto';

class Range {
  constructor(private sh: Sheet, private r: number, private c: number, private nr: number, private nc: number) {}
  getValues() {
    const out: unknown[][] = [];
    for (let i = 0; i < this.nr; i++) {
      const row: unknown[] = [];
      for (let j = 0; j < this.nc; j++) row.push(this.sh.cells.get(`${this.r + i},${this.c + j}`) ?? '');
      out.push(row);
    }
    return out;
  }
  setValues(v: unknown[][]) {
    v.forEach((row, i) => row.forEach((x, j) => this.sh.cells.set(`${this.r + i},${this.c + j}`, x)));
    return this;
  }
  setValue(x: unknown) { this.sh.cells.set(`${this.r},${this.c}`, x); return this; }
  setNumberFormat(f: string) { this.sh.formats.set(this.c, f); return this; }
}
export class Sheet {
  cells = new Map<string, unknown>();
  formats = new Map<number, string>();
  constructor(public name: string) {}
  setName(n: string) { this.name = n; return this; }
  getMaxRows() { return 1000; }
  getLastRow() {
    let m = 0;
    for (const k of this.cells.keys()) m = Math.max(m, Number(k.split(',')[0]));
    return m;
  }
  getRange(r: number, c: number, nr = 1, nc = 1) { return new Range(this, r, c, nr, nc); }
  setFrozenRows() {}
}
export class Book {
  sheets = new Map<string, Sheet>();
  constructor(public id: string = 'master') {}
  getId() { return this.id; }
  getSheetByName(n: string) { return [...this.sheets.values()].find((x) => x.name === n) ?? null; }
  insertSheet(n: string) { const s = new Sheet(n); this.sheets.set(n, s); return s; }
  getSheets() { return [...this.sheets.values()]; }
  deleteSheet(s: Sheet) { for (const [k, v] of this.sheets) if (v === s) this.sheets.delete(k); }
}
export const files = new Map<string, { parent: any }>();

export class Folder {
  folders = new Map<string, Folder>();
  files = new Map<string, { id: string; blob: any }>();
  constructor(public name: string) {}
  getFoldersByName(n: string) { const f = this.folders.get(n); return { hasNext: () => !!f, next: () => f! }; }
  createFolder(n: string) { const f = new Folder(n); this.folders.set(n, f); return f; }
  getFilesByName(n: string) { const f = this.files.get(n); return { hasNext: () => !!f, next: () => ({ getId: () => f!.id }) }; }
  createFile(blob: any) { const id = 'file-' + randomUUID(); this.files.set(blob.name, { id, blob }); return { getId: () => id }; }
}

export function installGas() {
  const book = new Book('master');
  const books = new Map<string, Book>([['master', book]]);
  const triggers: { handler: string; every: number }[] = [];
  const props = new Map<string, string>();
  const cache = new Map<string, string>();
  const root = new Map<string, Folder>();
  const mainFolder = new Folder('Markaz');
  const fileParent = new Map<string, Folder>([['master', mainFolder]]);
  const g = globalThis as any;
  g.console = console;
  g.SpreadsheetApp = {
    getActive: () => book,
    openById: (id: string) => { (g.__opens = (g.__opens || 0) + 1); const b = books.get(id); if (!b) throw new Error('No such spreadsheet ' + id); return b; },
    create: (name: string) => { const b = new Book('wb-' + books.size + '-' + name.slice(0, 20)); b.insertSheet('Sheet1'); books.set(b.id, b); fileParent.set(b.id, root.get('__drive_root') ?? (root.set('__drive_root', new Folder('root')), root.get('__drive_root')!)); return b; },
  };
  g.ScriptApp = {
    getProjectTriggers: () => triggers.map((t) => ({ getHandlerFunction: () => t.handler, _t: t })),
    deleteTrigger: (t: any) => { const i = triggers.indexOf(t._t); if (i >= 0) triggers.splice(i, 1); },
    newTrigger: (h: string) => ({ timeBased: () => ({ everyMinutes: (n: number) => ({ create: () => void triggers.push({ handler: h, every: n }) }) }) }),
  };
  g.PropertiesService = { getScriptProperties: () => ({
    getProperty: (k: string) => props.get(k) ?? null, setProperty: (k: string, v: string) => void props.set(k, v), deleteProperty: (k: string) => void props.delete(k) }) };
  g.CacheService = { getScriptCache: () => ({
    get: (k: string) => cache.get(k) ?? null, put: (k: string, v: string) => void cache.set(k, v),
    remove: (k: string) => void cache.delete(k) }) };
  g.LockService = { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) };
  g.Utilities = {
    DigestAlgorithm: { SHA_256: 'sha256' },
    MacAlgorithm: { HMAC_SHA_1: 'sha1' },
    computeHmacSignature: (alg: string, v: number[] | string, k: number[] | string) =>
      [...createHmac(alg, Array.isArray(k) ? Buffer.from(k.map((b) => (b + 256) % 256)) : k)
        .update(Array.isArray(v) ? Buffer.from(v.map((b) => (b + 256) % 256)) : v).digest()].map((b) => (b > 127 ? b - 256 : b)),
    computeHmacSha256Signature: (v: string, k: string) => [...createHmac('sha256', k).update(v).digest()].map((b) => (b > 127 ? b - 256 : b)),
    computeDigest: (_a: string, v: string) => [...createHash('sha256').update(v).digest()].map((b) => (b > 127 ? b - 256 : b)),
    getUuid: () => randomUUID(),
    base64EncodeWebSafe: (s: string) => Buffer.from(s).toString('base64url'),
    base64DecodeWebSafe: (s: string) => [...Buffer.from(s, 'base64url')],
    base64Decode: (s: string) => [...Buffer.from(s, 'base64')],
    newBlob: (bytes: number[], mime?: string, name?: string) => ({ name, mime, bytes, getDataAsString: () => Buffer.from(bytes.map((b) => (b + 256) % 256)).toString() }),
  };
  g.DriveApp = {
    getFileById: (id: string) => ({
      getParents: () => ({ next: () => fileParent.get(id)! }),
      moveTo: (f: Folder) => void fileParent.set(id, f),
    }),
  };
  return { book, books, props, cache, root, mainFolder, fileParent, triggers };
}
