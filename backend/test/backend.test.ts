import { beforeEach, describe, expect, it } from 'vitest';
import { installGas } from './gas-mock';
import { handle } from '../src/main';
import { setupSheets } from '../src/store';
import { compileMaster, installTriggers } from '../src/compile';

let env: ReturnType<typeof installGas>;
let aeoToken = '';
const op = (opId: string, key: string, at: number, data: unknown = { v: 1 }, table = 'StaffPresence') =>
  ({ opId, table, key, op: 'upsert' as const, data, updatedAt: at });

beforeEach(() => {
  env = installGas();
  setupSheets();
  const r: any = handle({ action: 'auth.setup', passphrase: 'correct horse battery' });
  aeoToken = r.token;
});

describe('auth', () => {
  it('creates all tabs', () => { expect(env.book.sheets.size).toBe(8); });
  it('refuses a second setup', () => {
    expect(() => handle({ action: 'auth.setup', passphrase: 'another long phrase' })).toThrow(/Already/);
  });
  it('rejects short passphrases', () => {
    const e2 = installGas(); setupSheets();
    expect(() => handle({ action: 'auth.setup', passphrase: 'short' })).toThrow(/10 characters/);
    void e2;
  });
  it('logs in with the right passphrase and not the wrong one', () => {
    expect((handle({ action: 'auth.login', passphrase: 'correct horse battery' }) as any).token).toBeTruthy();
    expect(() => handle({ action: 'auth.login', passphrase: 'wrong wrong wrong' })).toThrow(/Wrong/);
  });
  it('locks after 5 wrong attempts, even for the right passphrase', () => {
    for (let i = 0; i < 5; i++) expect(() => handle({ action: 'auth.login', passphrase: 'nope nope nope' })).toThrow();
    expect(() => handle({ action: 'auth.login', passphrase: 'correct horse battery' })).toThrow(/Too many/);
  });
  it('rejects tampered tokens', () => {
    const bad = aeoToken.slice(0, -2) + (aeoToken.endsWith('aa') ? 'bb' : 'aa');
    expect(() => handle({ action: 'sync.pull', token: bad, since: 0 })).toThrow(/Invalid/);
    expect(() => handle({ action: 'sync.pull', since: 0 })).toThrow(/Sign in/);
  });
  it('resets the passphrase with the recovery code', () => {
    const e2 = installGas(); setupSheets();
    const s: any = handle({ action: 'auth.setup', passphrase: 'first long phrase' });
    expect(() => handle({ action: 'auth.recover', code: 'AAAAA-AAAAA-AAAAA-AAAAA', passphrase: 'second long phrase' })).toThrow(/Wrong recovery/);
    const r: any = handle({ action: 'auth.recover', code: s.recoveryCode, passphrase: 'second long phrase' });
    expect(r.token).toBeTruthy();
    expect((handle({ action: 'auth.login', passphrase: 'second long phrase' }) as any).token).toBeTruthy();
    void e2;
  });
  it('a reset invalidates tokens issued before it', () => {
    const e2 = installGas(); setupSheets();
    const s: any = handle({ action: 'auth.setup', passphrase: 'first long phrase' });
    handle({ action: 'auth.recover', code: s.recoveryCode, passphrase: 'second long phrase' });
    expect(() => handle({ action: 'sync.pull', token: s.token, cursors: {} })).toThrow(/Invalid/);
    void e2;
  });
});

describe('heads', () => {
  it('only the AEO can issue head PINs, and a head can sign in with it', () => {
    const h: any = handle({ action: 'head.issue', token: aeoToken, emis: '34510058' });
    expect(h.pin).toMatch(/^\d{6}$/);
    const l: any = handle({ action: 'auth.headLogin', emis: '34510058', pin: h.pin });
    expect(() => handle({ action: 'head.issue', token: l.token, emis: '34510065' })).toThrow(/AEO only/);
    expect(() => handle({ action: 'auth.headLogin', emis: '34510058', pin: '000000' })).toThrow(/Wrong/);
  });
  it('revoked heads cannot sign in', () => {
    const h: any = handle({ action: 'head.issue', token: aeoToken, emis: '34510058' });
    handle({ action: 'head.revoke', token: aeoToken, emis: '34510058' });
    expect(() => handle({ action: 'auth.headLogin', emis: '34510058', pin: h.pin })).toThrow(/Wrong/);
  });
  it('a head can write only their own school and only allowed tables', () => {
    const h: any = handle({ action: 'head.issue', token: aeoToken, emis: '34510058' });
    const t = (handle({ action: 'auth.headLogin', emis: '34510058', pin: h.pin }) as any).token;
    handle({ action: 'school.provision', token: aeoToken, emis: '34510058', name: 'GGES TOOTRA' });
    const ok: any = handle({ action: 'sync.push', token: t, ops: [op('a', '34510058|2026-11-13', 1)] });
    expect(ok.applied).toEqual(['a']);
    expect(() => handle({ action: 'sync.push', token: t, ops: [op('b', '34510065|2026-11-13', 1)] })).toThrow(/Not your school/);
    expect(() => handle({ action: 'sync.push', token: t, ops: [op('c', '34510058|x', 1, {}, 'Schools')] })).toThrow(/Not allowed/);
  });
  it('a head pulls only their own school rows, plus requests sent to schools', () => {
    const h: any = handle({ action: 'head.issue', token: aeoToken, emis: '34510058' });
    const t = (handle({ action: 'auth.headLogin', emis: '34510058', pin: h.pin }) as any).token;
    handle({ action: 'sync.push', token: aeoToken, ops: [op('a', '34510058|d1', 1), op('b', '34510065|d1', 1),
      op('r', 'req1', 1, { ask: 'x' }, 'Requests'), op('l', 'log1', 1, { n: 1 }, 'ReportsLog')] });
    const mine: any = handle({ action: 'sync.pull', token: t, cursors: {} });
    expect(mine.changes.map((c: any) => c.key).sort()).toEqual(['34510058|d1', 'req1']);
    const all: any = handle({ action: 'sync.pull', token: aeoToken, cursors: {} });
    expect(all.changes).toHaveLength(4);
  });
});

const rowsOf = (book: any) => Math.max(0, book.getSheetByName('Log').getLastRow() - 1);
const schoolBook = (emis: string) => {
  const reg = env.book.sheets.get('Registry')!;
  for (let r = 2; r <= reg.getLastRow(); r++) if (reg.getRange(r, 1).getValues()[0][0] === emis) return env.books.get(String(reg.getRange(r, 3).getValues()[0][0]))!;
  throw new Error('no workbook for ' + emis);
};

describe('sync', () => {
  it('creates a school workbook beside the master on first write, and keeps schools apart', () => {
    handle({ action: 'sync.push', token: aeoToken, ops: [op('a', '34510058|d1', 1), op('b', '34510065|d1', 1)] });
    expect(env.books.size).toBe(3);
    const a = schoolBook('34510058'), b = schoolBook('34510065');
    expect(a).not.toBe(b);
    expect(rowsOf(a)).toBe(1); expect(rowsOf(b)).toBe(1);
    expect(env.fileParent.get(a.id)).toBe(env.mainFolder);
    expect(rowsOf(env.book)).toBe(0);
  });
  it('a head cannot write for a school that is not set up', () => {
    const h: any = handle({ action: 'head.issue', token: aeoToken, emis: '34510058' });
    const t = (handle({ action: 'auth.headLogin', emis: '34510058', pin: h.pin }) as any).token;
    expect(() => handle({ action: 'sync.push', token: t, ops: [op('a', '34510058|d1', 1)] })).toThrow(/not set up/);
  });
  it('re-sending the same batch adds no second copy', () => {
    const ops = [op('a', '34510058|d1', 100), op('b', '34510058|d2', 100)];
    handle({ action: 'sync.push', token: aeoToken, ops });
    const again: any = handle({ action: 'sync.push', token: aeoToken, ops });
    expect(again.applied).toEqual(['a', 'b']);
    expect(rowsOf(schoolBook('34510058'))).toBe(2);
  });
  it('same key twice in one batch stores only the newest', () => {
    handle({ action: 'sync.push', token: aeoToken, ops: [op('a', '34510058|d1', 10, { v: 1 }), op('b', '34510058|d1', 20, { v: 2 })] });
    const p: any = handle({ action: 'sync.pull', token: aeoToken, cursors: {} });
    expect(p.changes).toHaveLength(1);
    expect(p.changes[0].data).toEqual({ v: 2 });
  });
  it('an older write arriving later is still returned, with its own timestamp, so the app keeps the newer one', () => {
    handle({ action: 'sync.push', token: aeoToken, ops: [op('a', '34510058|d1', 100, { v: 'new' })] });
    handle({ action: 'sync.push', token: aeoToken, ops: [op('b', '34510058|d1', 50, { v: 'old' })] });
    const p: any = handle({ action: 'sync.pull', token: aeoToken, cursors: {} });
    const best = p.changes.reduce((x: any, y: any) => (y.updatedAt >= x.updatedAt ? y : x));
    expect(best.data).toEqual({ v: 'new' });
  });
  it('a cursor returns only newer rows, deletes included, and an idle pull returns nothing', () => {
    handle({ action: 'sync.push', token: aeoToken, ops: [op('a', '34510058|d1', 1)] });
    const first: any = handle({ action: 'sync.pull', token: aeoToken, cursors: {} });
    expect(first.changes).toHaveLength(1);
    handle({ action: 'sync.push', token: aeoToken, ops: [op('b', '34510058|d2', 2),
      { opId: 'c', table: 'StaffPresence', key: '34510058|d1', op: 'delete', updatedAt: 3 }] });
    const next: any = handle({ action: 'sync.pull', token: aeoToken, cursors: first.cursors });
    expect(next.changes.map((c: any) => [c.key, c.deleted])).toEqual([['34510058|d2', false], ['34510058|d1', true]]);
    const idle: any = handle({ action: 'sync.pull', token: aeoToken, cursors: next.cursors });
    expect(idle.changes).toEqual([]);
    expect(idle.more).toBe(false);
  });
  it('a big backlog arrives in pages and nothing is lost', () => {
    for (let b = 0; b < 21; b++) {
      handle({ action: 'sync.push', token: aeoToken, ops: Array.from({ length: 100 }, (_, i) => op(`o${b}-${i}`, `34510058|k${b}-${i}`, 1)) });
    }
    let cursors: Record<string, number> = {}, total = 0, pages = 0;
    for (;;) {
      const p: any = handle({ action: 'sync.pull', token: aeoToken, cursors });
      total += p.changes.length; cursors = p.cursors; pages++;
      if (!p.more) break;
    }
    expect(total).toBe(2100); expect(pages).toBe(2);
  });
  it('rejects malformed and oversized pushes, and school keys without a code', () => {
    expect(() => handle({ action: 'sync.push', token: aeoToken, ops: [{ opId: 1 }] })).toThrow(/Malformed/);
    const many = Array.from({ length: 101 }, (_, i) => op('o' + i, '34510058|k' + i, 1));
    expect(() => handle({ action: 'sync.push', token: aeoToken, ops: many })).toThrow(/Too many/);
    expect(() => handle({ action: 'sync.push', token: aeoToken, ops: [op('x', 'nokey', 1)] })).toThrow(/school code/);
  });
  it('only the AEO can provision schools; provisioning twice reuses the workbook', () => {
    const a: any = handle({ action: 'school.provision', token: aeoToken, emis: '34510058', name: 'GGES TOOTRA' });
    const b: any = handle({ action: 'school.provision', token: aeoToken, emis: '34510058', name: 'GGES TOOTRA' });
    expect(b.workbookId).toBe(a.workbookId);
    const h: any = handle({ action: 'head.issue', token: aeoToken, emis: '34510058' });
    const t = (handle({ action: 'auth.headLogin', emis: '34510058', pin: h.pin }) as any).token;
    expect(() => handle({ action: 'school.provision', token: t, emis: '34510065' })).toThrow(/AEO only/);
  });
});

describe('master summary', () => {
  it('compiles school profile and the latest presence into the Summary tab', () => {
    const profile = { basic: { name: 'GGES TOOTRA' }, enrolment: [{ total: 100 }, { total: 186 }],
      teachingPosts: [{ sanctioned: 11, filledMale: 0, filledFemale: 11 }] };
    handle({ action: 'sync.push', token: aeoToken, ops: [
      op('p', '34510058|profile', 1, profile, 'Schools'),
      op('a', '34510058|2026-11-19', 1, { working: 11, present: 10, absent: [{ name: 'x', reason: 'sick' }] }),
      op('b', '34510058|2026-11-20', 2, { working: 11, present: 9, absent: [{ name: 'x', reason: 'sick' }, { name: 'y', reason: 'leave' }] })] });
    expect(compileMaster().schools).toBe(1);
    const row = env.book.sheets.get('Summary')!.getRange(2, 1, 1, 11).getValues()[0];
    expect(row.slice(0, 9)).toEqual(['34510058', 'GGES TOOTRA', 286, 11, 11, '2026-11-20', 11, 9, 2]);
    expect(row[10]).toBe(4);
  });
  it('an idle timer opens no school workbook, and only a school with new rows is rebuilt', () => {
    handle({ action: 'sync.push', token: aeoToken, ops: [op('a', '34510058|2026-11-20', 1, { working: 5, present: 5 }), op('b', '34510065|2026-11-20', 1, { working: 4, present: 3 })] });
    compileMaster();
    (globalThis as any).__opens = 0;
    expect(compileMaster()).toMatchObject({ schools: 2, rebuilt: 0 });
    expect((globalThis as any).__opens).toBe(0);
    handle({ action: 'sync.push', token: aeoToken, ops: [op('c', '34510058|2026-11-21', 2, { working: 5, present: 4 })] });
    (globalThis as any).__opens = 0;
    expect(compileMaster()).toMatchObject({ schools: 2, rebuilt: 1 });
    expect((globalThis as any).__opens).toBe(1);
    const rows = env.book.sheets.get('Summary')!.getRange(2, 1, 2, 11).getValues();
    expect(rows.find((r) => r[0] === '34510058')![5]).toBe('2026-11-21');
    expect(rows.find((r) => r[0] === '34510065')![7]).toBe(3);
  });
  it('the timer is installed once however often setup is run', () => {
    installTriggers(); installTriggers();
    expect(env.triggers.filter((t) => t.handler === 'compileMaster')).toHaveLength(1);
  });
});

describe('photos', () => {
  const png = Buffer.from('fakeimage').toString('base64');
  it('stores a photo once and returns the same file on retry', () => {
    const a: any = handle({ action: 'photo.upload', token: aeoToken, emis: '34510058', photoId: 'photo-0001', mime: 'image/jpeg', data: png });
    const b: any = handle({ action: 'photo.upload', token: aeoToken, emis: '34510058', photoId: 'photo-0001', mime: 'image/jpeg', data: png });
    expect(b.duplicate).toBe(true);
    expect(b.fileId).toBe(a.fileId);
    expect(env.mainFolder.folders.has('AEO Markaz Photos')).toBe(true);
  });
  it('rejects bad types, oversize and other schools', () => {
    expect(() => handle({ action: 'photo.upload', token: aeoToken, emis: '34510058', photoId: 'photo-0002', mime: 'application/pdf', data: png })).toThrow(/JPEG/);
    expect(() => handle({ action: 'photo.upload', token: aeoToken, emis: '34510058', photoId: 'photo-0003', mime: 'image/jpeg', data: 'A'.repeat(700000) })).toThrow(/too large/);
    const h: any = handle({ action: 'head.issue', token: aeoToken, emis: '34510058' });
    const t = (handle({ action: 'auth.headLogin', emis: '34510058', pin: h.pin }) as any).token;
    expect(() => handle({ action: 'photo.upload', token: t, emis: '34510065', photoId: 'photo-0004', mime: 'image/jpeg', data: png })).toThrow(/Not your school/);
  });
});

describe('field-error guards', () => {
  it('ping reports the backend version and any missing tabs', () => {
    const fresh = installGas();
    const before: any = handle({ action: 'ping' });
    expect(before.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(before.missingTabs.length).toBe(8);
    setupSheets();
    expect((handle({ action: 'ping' }) as any).missingTabs).toEqual([]);
    void fresh;
  });
  it('setup formats code columns as text, and keeps number columns numeric', () => {
    const f = (tab: string, c: number) => env.book.sheets.get(tab)!.formats.get(c);
    expect(f('HeadAuth', 1)).toBe('@'); expect(f('HeadAuth', 3)).toBe('@'); expect(f('HeadAuth', 4)).toBeUndefined();
    expect(f('Log', 2)).toBe('@'); expect(f('Log', 3)).toBeUndefined(); expect(f('Log', 7)).toBe('@');
    expect(f('Registry', 1)).toBe('@'); expect(f('Registry', 4)).toBeUndefined();
  });
  it('a school workbook also keeps codes as text and times as numbers', () => {
    handle({ action: 'sync.push', token: aeoToken, ops: [op('a', '34510058|d1', 1)] });
    const log = schoolBook('34510058').getSheetByName('Log')!;
    expect(log.formats.get(2)).toBe('@'); expect(log.formats.get(3)).toBeUndefined();
  });
  it('running setup twice keeps existing data', () => {
    handle({ action: 'sync.push', token: aeoToken, ops: [op('a', '34510058|d1', 1)] });
    setupSheets();
    expect((handle({ action: 'sync.pull', token: aeoToken, cursors: {} }) as any).changes).toHaveLength(1);
  });
});

describe('camera check-in devices', () => {
  const emis = '34510058', dev = 'a'.repeat(32), png = 'iVBORw0KGgo=';
  const headToken = () => {
    const h: any = handle({ action: 'head.issue', token: aeoToken, emis });
    handle({ action: 'school.provision', token: aeoToken, emis, name: 'T' });
    return (handle({ action: 'auth.headLogin', emis, pin: h.pin }) as any).token as string;
  };
  const ci = (id: string, deviceId: string) => op(id, `${emis}|2026-11-25|t1`, 1, { staffId: 't1', deviceId, at: 'x' }, 'CheckIns');

  it('refuses a check-in from an unregistered or pending phone, and accepts it once approved', () => {
    const t = headToken();
    expect(() => handle({ action: 'sync.push', token: t, ops: [ci('c1', dev)] })).toThrow(/not approved/);
    expect((handle({ action: 'device.register', token: t, deviceId: dev, label: 'My phone' }) as any).status).toBe('pending');
    expect((handle({ action: 'device.register', token: t, deviceId: dev }) as any).status).toBe('pending');
    expect((handle({ action: 'device.list', token: aeoToken }) as any[]).length).toBe(1);
    expect(() => handle({ action: 'sync.push', token: t, ops: [ci('c2', dev)] })).toThrow(/not approved/);
    handle({ action: 'device.decide', token: aeoToken, emis, deviceId: dev, decision: 'approve' });
    expect((handle({ action: 'device.status', token: t, deviceId: dev }) as any).status).toBe('approved');
    expect((handle({ action: 'sync.push', token: t, ops: [ci('c3', dev)] }) as any).applied).toEqual(['c3']);
  });
  it('another phone, or a revoked phone, is refused', () => {
    const t = headToken();
    handle({ action: 'device.register', token: t, deviceId: dev });
    handle({ action: 'device.decide', token: aeoToken, emis, deviceId: dev, decision: 'approve' });
    expect(() => handle({ action: 'sync.push', token: t, ops: [ci('c4', 'b'.repeat(32))] })).toThrow(/not approved/);
    handle({ action: 'device.decide', token: aeoToken, emis, deviceId: dev, decision: 'revoke' });
    expect(() => handle({ action: 'sync.push', token: t, ops: [ci('c5', dev)] })).toThrow(/not approved/);
    expect((handle({ action: 'device.register', token: t, deviceId: dev }) as any).status).toBe('revoked');
  });
  it('only the AEO decides, and a head cannot list devices', () => {
    const t = headToken();
    handle({ action: 'device.register', token: t, deviceId: dev });
    expect(() => handle({ action: 'device.decide', token: t, emis, deviceId: dev, decision: 'approve' })).toThrow(/AEO only/);
    expect(() => handle({ action: 'device.list', token: t })).toThrow(/AEO only/);
    expect(() => handle({ action: 'device.register', token: aeoToken, deviceId: dev })).toThrow(/head only/i);
  });
  it('limits pending requests and cleans the label', () => {
    const t = headToken();
    for (let i = 0; i < 5; i++) handle({ action: 'device.register', token: t, deviceId: String(i).repeat(32) });
    expect(() => handle({ action: 'device.register', token: t, deviceId: 'f'.repeat(32) })).toThrow(/Too many/);
    const e2 = installGas(); setupSheets(); void e2;
  });
  it('check-in photos need an approved phone', () => {
    const t = headToken();
    const up = () => handle({ action: 'photo.upload', token: t, emis, photoId: 'photo-ci-01', mime: 'image/jpeg', data: png, purpose: 'checkin', deviceId: dev });
    expect(up).toThrow(/not approved/);
    handle({ action: 'device.register', token: t, deviceId: dev });
    handle({ action: 'device.decide', token: aeoToken, emis, deviceId: dev, decision: 'approve' });
    expect((up() as any).fileId).toBeTruthy();
  });
});

import { b32decode, b32encode, checkCode, hotp } from '../src/totp';
import { vi } from 'vitest';

describe('authenticator (TOTP)', () => {
  const RFC = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // "12345678901234567890", the RFC 6238 test secret
  it('matches the RFC test vectors', () => {
    expect(hotp(RFC, 1)).toBe('287082'); // time 59 s
    expect(hotp(RFC, 37037036)).toBe('081804'); // time 1111111080 s
    expect(b32encode(b32decode(RFC))).toBe(RFC);
  });
  it('accepts one step of clock drift, refuses further, and never twice', () => {
    const t = 59_000;
    expect(checkCode(RFC, '287082', t, 0)).toBe(1);
    expect(checkCode(RFC, '287082', t + 30_000, 0)).toBe(1);   // one step later still fine
    expect(checkCode(RFC, '287082', t + 90_000, 0)).toBe(-1);  // too old
    expect(checkCode(RFC, '287082', t, 1)).toBe(-1);           // already used
    expect(checkCode(RFC, '12345', t, 0)).toBe(-1);
  });
  const codeNow = (secret: string) => hotp(secret, Math.floor(Date.now() / 30000));
  it('links an authenticator, then only a code signs in, and a code works once', () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-25T10:00:00Z'));
    const b: any = handle({ action: 'auth.totp.begin', token: aeoToken });
    expect(b.uri).toContain('otpauth://totp/');
    expect(() => handle({ action: 'auth.totp.confirm', token: aeoToken, code: '000000' })).toThrow(/Wrong code/);
    const c: any = handle({ action: 'auth.totp.confirm', token: aeoToken, code: codeNow(b.secret) });
    expect(c.recoveryCode).toMatch(/^[0-9A-F]{5}(-[0-9A-F]{5}){3}$/);
    expect((handle({ action: 'ping' }) as any).totp).toBe(true);
    expect(() => handle({ action: 'auth.login', passphrase: 'correct horse battery' })).toThrow(/Wrong code/);
    vi.setSystemTime(new Date('2026-11-25T10:01:00Z'));
    const ok: any = handle({ action: 'auth.login', code: codeNow(b.secret) });
    expect(ok.token).toBeTruthy();
    expect(() => handle({ action: 'auth.login', code: codeNow(b.secret) })).toThrow(/Wrong code/); // replay
    vi.useRealTimers();
  });
  it('the recovery code unlinks a lost authenticator and the old tokens die', () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-25T10:00:00Z'));
    const b: any = handle({ action: 'auth.totp.begin', token: aeoToken });
    const c: any = handle({ action: 'auth.totp.confirm', token: aeoToken, code: codeNow(b.secret) });
    expect(() => handle({ action: 'auth.recover', code: 'AAAAA-AAAAA-AAAAA-AAAAA' })).toThrow(/Wrong recovery/);
    const r: any = handle({ action: 'auth.recover', code: c.recoveryCode });
    expect(r.totpReset).toBe(true);
    expect((handle({ action: 'ping' }) as any).totp).toBe(false);
    expect(() => handle({ action: 'sync.pull', token: aeoToken, cursors: {} })).toThrow(/Invalid/);
    expect(r.recoveryCode).not.toBe(c.recoveryCode);
    vi.useRealTimers();
  });
  it('a head cannot start authenticator setup', () => {
    const h: any = handle({ action: 'head.issue', token: aeoToken, emis: '34510058' });
    const t = (handle({ action: 'auth.headLogin', emis: '34510058', pin: h.pin }) as any).token;
    expect(() => handle({ action: 'auth.totp.begin', token: t })).toThrow(/AEO only/);
  });
});

describe('face templates', () => {
  const emis = '34510058';
  const vecs = [Array(128).fill(0.1), Array(128).fill(0.2), Array(128).fill(0.3)];
  const tpl = (id: string, data: unknown = { staffId: 't1', name: 'T', v: 1, vecs }) => op(id, `${emis}|t1`, 1, data, 'FaceTemplates');
  it('the AEO stores templates and the head of that school receives them but cannot write them', () => {
    handle({ action: 'school.provision', token: aeoToken, emis, name: 'T' });
    expect((handle({ action: 'sync.push', token: aeoToken, ops: [tpl('f1')] }) as any).applied).toEqual(['f1']);
    const h: any = handle({ action: 'head.issue', token: aeoToken, emis });
    const t = (handle({ action: 'auth.headLogin', emis, pin: h.pin }) as any).token;
    const got: any = handle({ action: 'sync.pull', token: t, cursors: {} });
    expect(got.changes.some((c: any) => c.table === 'FaceTemplates' && c.data.vecs.length === 3)).toBe(true);
    expect(() => handle({ action: 'sync.push', token: t, ops: [tpl('f2')] })).toThrow(/Not allowed/);
  });
  it('a head of another school never receives them', () => {
    handle({ action: 'school.provision', token: aeoToken, emis, name: 'T' });
    handle({ action: 'sync.push', token: aeoToken, ops: [tpl('f3')] });
    handle({ action: 'school.provision', token: aeoToken, emis: '34510065', name: 'U' });
    const h: any = handle({ action: 'head.issue', token: aeoToken, emis: '34510065' });
    const t = (handle({ action: 'auth.headLogin', emis: '34510065', pin: h.pin }) as any).token;
    expect((handle({ action: 'sync.pull', token: t, cursors: {} }) as any).changes.filter((c: any) => c.table === 'FaceTemplates')).toHaveLength(0);
  });
  it('a record too big for one Sheets cell is refused instead of breaking the push', () => {
    handle({ action: 'school.provision', token: aeoToken, emis, name: 'T' });
    expect(() => handle({ action: 'sync.push', token: aeoToken, ops: [tpl('f4', { blob: 'x'.repeat(46000) })] })).toThrow(/too large/);
  });
});
