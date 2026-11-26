// Phase 0 load test: simulates N school heads saving presence records and photos at the same time.
// Usage: AEO_URL=<web app url> AEO_PASS=<passphrase> node simulate-heads.mjs [heads=20] [rounds=5]
const URL_ = process.env.AEO_URL, PASS = process.env.AEO_PASS;
const HEADS = Number(process.argv[2] || 20), ROUNDS = Number(process.argv[3] || 5);
if (!URL_ || !PASS) { console.error('Set AEO_URL and AEO_PASS'); process.exit(1); }

const lat = { login: [], push: [], pull: [], photo: [] };
const errs = {};
async function call(kind, body) {
  const t = performance.now();
  try {
    const r = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
    const j = await r.json();
    lat[kind].push(performance.now() - t);
    if (!j.ok) { errs[j.code] = (errs[j.code] || 0) + 1; return null; }
    return j.result;
  } catch (e) { errs.network = (errs.network || 0) + 1; return null; }
}
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))]) : 0; };
// 1x1 JPEG, enough to exercise the Drive path without large uploads
const JPEG = '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

const aeo = await call('login', { action: 'auth.login', passphrase: PASS });
if (!aeo) { console.error('AEO login failed', errs); process.exit(1); }
const heads = [];
for (let i = 0; i < HEADS; i++) {
  const emis = String(90000001 + i);
  await call('login', { action: 'school.provision', token: aeo.token, emis, name: 'TEST school ' + (i + 1) + ' (delete after the load test)' });
  const iss = await call('login', { action: 'head.issue', token: aeo.token, emis });
  const lg = iss && await call('login', { action: 'auth.headLogin', emis, pin: iss.pin });
  if (lg) heads.push({ emis, token: lg.token });
}
console.log(`${heads.length}/${HEADS} heads signed in`);

const t0 = performance.now();
await Promise.all(heads.map(async (h) => {
  for (let r = 0; r < ROUNDS; r++) {
    const now = Date.now();
    const ops = ['StaffPresence', 'AbsenceReasons', 'UtilityBills'].map((table, k) => ({
      opId: `${h.emis}-${r}-${k}`, table, key: `${h.emis}|2026-11-${10 + r}|${k}`, op: 'upsert',
      data: { working: 12, present: 11 - k, note: 'sim' }, updatedAt: now + k,
    }));
    await call('push', { action: 'sync.push', token: h.token, ops });
    if (r === 0) await call('photo', { action: 'photo.upload', token: h.token, emis: h.emis, photoId: `sim${h.emis}${r}`.padEnd(12, '0'), mime: 'image/jpeg', data: JPEG });
    await call('pull', { action: 'sync.pull', token: h.token, cursors: {} });
  }
}));
const wall = Math.round(performance.now() - t0);
let total = 0, cursors = {};
for (let pg = 0; pg < 50; pg++) {
  const r = await call('pull', { action: 'sync.pull', token: aeo.token, cursors });
  if (!r) { total = NaN; break; }
  total += r.changes.length; cursors = r.cursors;
  if (!r.more) break;
}
const refresh = await call('pull', { action: 'master.refresh', token: aeo.token });

console.log(`\nWall time ${wall} ms for ${heads.length} heads x ${ROUNDS} rounds`);
for (const k of Object.keys(lat)) console.log(`${k.padEnd(6)} n=${String(lat[k].length).padEnd(4)} p50=${q(lat[k], .5)} ms  p95=${q(lat[k], .95)} ms  max=${q(lat[k], 1)} ms`);
console.log('Errors by code:', Object.keys(errs).length ? errs : 'none');
console.log(`Rows the AEO sees after the run: ${total} (expected ${heads.length * ROUNDS * 3})`);
console.log(refresh ? `Master summary compiled for ${refresh.schools} schools` : 'master.refresh failed');
console.log('Now open Apps Script > Executions and Dashboard quota page to record daily usage.');
