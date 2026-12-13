import { store } from '../store';
import { useEffect, useState } from 'react';
import { pinsCsv } from '../schoolList';
import QRCode from 'qrcode';
import { call, EXPECTED_SERVER_MAJOR_MINOR, sessionOf } from '../api';
import { db } from '../db';
import { useLiveQuery } from '../live';
import { versionProblem } from '../messages';
import { useT, roleWords } from '../i18n';
import { Conn } from '../conn';

type RoleKey = 'head' | 'teacher' | 'aeo' | 'dmo';

export function LoginPage({ conn }: { conn: Conn }) {
  const { t, lang } = useT();
  const url = conn.url;
  const saved = store.getItem('role') ?? '';
  const [role, setRole] = useState<RoleKey>((['head', 'teacher', 'aeo', 'dmo'].includes(saved) ? saved : 'head') as RoleKey);
  const [tid, setTid] = useState(store.getItem('tid') ?? '');
  const [dcode, setDcode] = useState(store.getItem('dcode') ?? '');
  const [user, setUser] = useState(store.getItem('aeoUser') ?? ''), [pw, setPw] = useState(''), [pw2, setPw2] = useState(''), [code, setCode] = useState('');
  const [emis, setEmis] = useState(store.getItem('emis') ?? ''), [pin, setPin] = useState(''), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false);
  const [totpOn, setTotpOn] = useState(false), [setUp, setSetUp] = useState(true), [rec, setRec] = useState('');
  useEffect(() => {
    if (!url || !conn.online) return;
    call<{ totp?: boolean; setUp?: boolean }>(url, { action: 'ping' }, 15000).then((p) => { setTotpOn(!!p.totp); setSetUp(p.setUp !== false); }).catch(() => undefined);
  }, [url, conn.online]);
  const creating = role === 'aeo' && !setUp;

  async function signIn() {
    setBusy(true); setMsg('');
    try {
      const p = await call<{ version?: string; missingTabs?: string[]; totp?: boolean; setUp?: boolean }>(url, { action: 'ping' }, 15000);
      if (p.missingTabs?.length) return setMsg(`Setup incomplete: missing tabs ${p.missingTabs.join(', ')}. In Apps Script run setupSheets.`);
      const v = versionProblem(p.version, EXPECTED_SERVER_MAJOR_MINOR, lang); if (v) return setMsg(v);
      setTotpOn(!!p.totp); setSetUp(p.setUp !== false);
      let token: string;
      if (role === 'aeo' && p.setUp === false) {
        if (pw.length < 8) return setMsg(t('pwShort'));
        if (pw !== pw2) return setMsg(t('pwMismatch'));
        const r = await call<{ token: string; recoveryCode: string }>(url, { action: 'auth.setup', username: user.trim(), password: pw });
        token = r.token; setRec(r.recoveryCode);
      } else if (role === 'aeo') {
        token = (await call<{ token: string }>(url, { action: 'auth.login', username: user.trim(), password: pw, ...(p.totp ? { code: code.trim() } : {}) })).token;
      } else if (role === 'dmo') {
        token = (await call<{ token: string }>(url, { action: 'auth.guestLogin', code: dcode.trim().toUpperCase(), pin: pin.trim() })).token;
      } else if (role === 'teacher') {
        token = (await call<{ token: string }>(url, { action: 'auth.teacherLogin', emis: emis.trim(), tid: tid.trim().toUpperCase(), pin: pin.trim() })).token;
      } else {
        token = (await call<{ token: string }>(url, { action: 'auth.headLogin', emis: emis.trim(), pin: pin.trim() })).token;
      }
      store.setItem('role', role);
      if (role === 'head' || role === 'teacher') store.setItem('emis', emis.trim());
      if (role === 'teacher') store.setItem('tid', tid.trim().toUpperCase());
      if (role === 'aeo') store.setItem('aeoUser', user.trim());
      if (role === 'dmo') store.setItem('dcode', dcode.trim().toUpperCase());
      if (role === 'aeo' && p.setUp === false) { setPendingRec(token); return; }
      await conn.saveAuth(url, token); setPw(''); setPw2(''); setCode(''); setPin('');
    } catch (e) { setMsg(conn.friendlyErr(e)); } finally { setBusy(false); }
  }
  // After creating the account the recovery code is shown once, then the app opens.
  const [pendingToken, setPendingRec] = useState('');
  if (pendingToken && rec) return (
    <div className="card">
      <div role="status" className="text-brand font-semibold">{t('accountCreated')}</div>
      <div className="text-sm">{t('saveRecovery')}</div>
      <div className="text-xl font-bold tracking-wider select-all" dir="ltr">{rec}</div>
      <button className="btn" onClick={() => void conn.saveAuth(url, pendingToken)}>{t('recSaved')}</button>
    </div>
  );
  const pick = (r: RoleKey) => { setRole(r); setPin(''); setMsg(''); };
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); void signIn(); }}>
      <label className="text-sm font-semibold">{t('signInAs')}
        <select aria-label={t('signInAs')} className="field mt-1 w-full" value={role} onChange={(e) => pick(e.target.value as RoleKey)}>
          <option value="head">{t('roleHead')}</option><option value="teacher">{t('roleTeacher')}</option>
          <option value="aeo">{roleWords("CMO")}</option>
          {import.meta.env.VITE_ROLE !== 'AEO' && <option value="dmo">{t('roleDmo')}</option>}
        </select>
      </label>
      {creating && <div className="text-sm text-[#4b5b53]">{t('createHint')}</div>}
      {(role === 'head' || role === 'teacher') && <input aria-label="School code" className="field" inputMode="numeric" autoComplete="username" placeholder={t('schoolCode')} value={emis} onChange={(e) => setEmis(e.target.value)} />}
      {role === 'dmo' && <input aria-label="DMO code" className="field" autoCapitalize="characters" placeholder={t('dmoCode')} value={dcode} onChange={(e) => setDcode(e.target.value)} />}
      {role === 'teacher' && <input aria-label="Teacher code" className="field" autoCapitalize="characters" placeholder={t('teacherCode')} value={tid} onChange={(e) => setTid(e.target.value)} />}
      {role === 'aeo' ? (<>
        <input aria-label="Username" className="field" autoCapitalize="none" autoComplete="username" placeholder={t('username')} value={user} onChange={(e) => setUser(e.target.value)} />
        <input aria-label="Password" className="field" type="password" autoComplete={creating ? 'new-password' : 'current-password'} placeholder={t('password')} value={pw} onChange={(e) => setPw(e.target.value)} />
        {creating && <input aria-label="Confirm password" className="field" type="password" autoComplete="new-password" placeholder={t('password2')} value={pw2} onChange={(e) => setPw2(e.target.value)} />}
        {!creating && totpOn && <input aria-label="Authenticator code" className="field" inputMode="numeric" maxLength={6} autoComplete="one-time-code" placeholder={t('code6')} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />}
      </>) : (
        <input aria-label="PIN" className="field" type="password" inputMode="numeric" autoComplete="one-time-code" placeholder="PIN" value={pin} onChange={(e) => setPin(e.target.value)} />
      )}
      <button className="btn disabled:opacity-60" type="submit" disabled={busy}>{busy ? '⏳ ' : ''}{creating ? t('createAccount') : t('signIn')}</button>
      {msg && <div role="alert" className="text-sm text-warn font-semibold">{msg}</div>}
      {role === 'aeo' && totpOn && !creating && <LostPhone conn={conn} url={url} onDone={() => { setTotpOn(false); setMsg(t('linkAgain')); }} />}
    </form>
  );
}

/** Shown to the owner straight after signing in until an authenticator is linked. It cannot be skipped. */
export function LinkGate({ conn, children }: { conn: Conn; children: React.ReactNode }) {
  const { t } = useT();
  const s = sessionOf(conn.token);
  const owner = s?.role === 'aeo' && !s.guest;
  const [totp, setTotp] = useState<boolean | null>(null);
  // Test mode: the owner may skip linking the authenticator until this browser tab is closed.
  const [skip, setSkip] = useState(() => { try { return sessionStorage.getItem('linkSkip') === '1'; } catch { return false; } });
  useEffect(() => {
    if (!owner || !conn.online) return;
    call<{ totp?: boolean }>(conn.url, { action: 'ping' }, 15000).then((p) => setTotp(!!p.totp)).catch(() => undefined);
  }, [owner, conn.url, conn.online, conn.token]);
  if (owner && totp === false && !skip) return (
    <div className="card">
      <b className="text-lg">{t('gateTitle')}</b>
      <div className="text-sm">{t('gateHint')}</div>
      <TotpSetup conn={conn} onLinked={() => setTotp(true)} />
      <button className="btn-ghost" onClick={() => { try { sessionStorage.setItem('linkSkip', '1'); } catch { /* ignore */ } setSkip(true); }}>{t('gateSkip')}</button>
    </div>
  );
  return <>{children}</>;
}

/** The AEO makes a PIN for a school head. The PIN is shown once; only a hash is stored on the server. */
export function PinMaker({ conn }: { conn: Conn }) {
  const { t } = useT();
  const rows = useLiveQuery(() => db.records.toArray(), []);
  const schools = rows.filter((r) => r.table === 'Schools' && !r.deleted).map((r) => ({ emis: r.key.split('|')[0], name: (r.data as { basic: { name: string } }).basic.name }));
  const [emis, setEmis] = useState(''), [pin, setPin] = useState(''), [err, setErr] = useState('');
  const chosen = emis || schools[0]?.emis || '';
  async function make() {
    setErr(''); setPin('');
    try { const r = await call<{ pin: string }>(conn.url, { action: 'head.issue', token: conn.token, emis: chosen }); setPin(r.pin); }
    catch (e) { setErr(conn.friendlyErr(e)); }
  }
  const [all, setAll] = useState<{ emis: string; name: string; pin: string }[]>([]), [prog, setProg] = useState(''), [sure, setSure] = useState(false);
  async function makeAll() {
    if (!sure) { setSure(true); return; }
    setSure(false); setErr(''); setAll([]);
    const out: { emis: string; name: string; pin: string }[] = [];
    for (const [i, sc] of schools.entries()) {
      setProg(`${i + 1} / ${schools.length}`);
      try { const r = await call<{ pin: string }>(conn.url, { action: 'head.issue', token: conn.token, emis: sc.emis }, 60000); out.push({ ...sc, pin: r.pin }); setAll([...out]); }
      catch (e) { setErr(sc.name + ': ' + conn.friendlyErr(e)); break; }
    }
    setProg('');
  }
  function download() {
    const url = URL.createObjectURL(new Blob([pinsCsv(all)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = 'school-pins.csv'; a.click(); URL.revokeObjectURL(url);
  }
  if (!schools.length) return null;
  return (
    <div className="border-t border-line pt-3 flex flex-col gap-2">
      <b>{t('makePin')}</b>
      <select aria-label={t('schools')} className="field" value={chosen} onChange={(e) => { setEmis(e.target.value); setPin(''); }}>
        {schools.map((s) => <option key={s.emis} value={s.emis}>{s.name} ({s.emis})</option>)}
      </select>
      <button className="btn-ghost" onClick={make}>{t('makePinBtn')}</button>
      {pin && <div role="status" className="text-sm">{t('pinIs')} <b className="text-2xl tracking-widest">{pin}</b></div>}
      <button className="btn-ghost" onClick={makeAll} disabled={!!prog}>{prog || (sure ? t('pinAllSure') : t('pinAll'))}</button>
      {all.length > 0 && <button className="btn" onClick={download}>{t('pinCsv')} ({all.length})</button>}
      {err && <div role="alert" className="text-warn text-sm">{err}</div>}
    </div>
  );
}

/** Links Google Authenticator. The QR code is drawn here in the browser; the key never goes to any other site. */
export function TotpSetup({ conn, onLinked }: { conn: Conn; onLinked: () => void }) {
  const { t } = useT();
  const [info, setInfo] = useState<{ secret: string; uri: string } | null>(null), [qr, setQr] = useState('');
  const [code, setCode] = useState(''), [rec, setRec] = useState(''), [err, setErr] = useState('');
  async function begin() {
    setErr('');
    try { const r = await call<{ secret: string; uri: string }>(conn.url, { action: 'auth.totp.begin', token: conn.token }); setInfo(r); setQr(await QRCode.toDataURL(r.uri, { margin: 1, width: 220 })); }
    catch (e) { setErr(conn.friendlyErr(e)); }
  }
  async function confirm() {
    setErr('');
    try { const r = await call<{ recoveryCode: string }>(conn.url, { action: 'auth.totp.confirm', token: conn.token, code: code.trim() }); setRec(r.recoveryCode); setInfo(null); conn.flash(t('linked')); }
    catch (e) { setErr(conn.friendlyErr(e)); }
  }
  if (rec) return (
    <div className="border-t border-line pt-3 flex flex-col gap-2">
      <div role="status" className="text-brand font-semibold">{t('linked')}</div>
      <div className="text-sm">{t('saveRecovery')}</div>
      <div className="text-xl font-bold tracking-wider select-all" dir="ltr">{rec}</div>
      <button className="btn-ghost" onClick={() => { setRec(''); onLinked(); }}>OK</button>
    </div>
  );
  return (
    <div className="border-t border-line pt-3 flex flex-col gap-2">
      {!info ? <button className="btn" onClick={begin}>{t('setupAuth')}</button> : (
        <>
          <div className="text-sm">{t('scanQr')}</div>
          {qr && <img src={qr} alt="QR" width={220} height={220} className="self-center" />}
          <div className="text-center font-mono tracking-widest select-all" dir="ltr">{info.secret.match(/.{1,4}/g)?.join(' ')}</div>
          <label className="text-sm">{t('confirmCode')}
            <input className="field mt-1" inputMode="numeric" maxLength={6} autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          </label>
          <button className="btn" onClick={confirm}>{t('save')}</button>
        </>
      )}
      {err && <div role="alert" className="text-warn text-sm">{err}</div>}
    </div>
  );
}

/** Lost phone: the recovery code unlinks the authenticator and signs the AEO in so a new one can be linked. */
export function LostPhone({ conn, url, onDone }: { conn: Conn; url: string; onDone: () => void }) {
  const { t } = useT();
  const [code, setCode] = useState(''), [err, setErr] = useState(''), [rec, setRec] = useState('');
  async function go() {
    setErr('');
    try { const r = await call<{ token: string; recoveryCode: string }>(url, { action: 'auth.recover', code }); await conn.saveAuth(url, r.token); setRec(r.recoveryCode); setCode(''); }
    catch (e) { setErr(conn.friendlyErr(e)); }
  }
  return (
    <details className="text-sm"><summary>{t('lostPhone')}</summary>
      <div className="flex flex-col gap-2 mt-2">
        <input className="field" dir="ltr" placeholder="XXXXX-XXXXX-XXXXX-XXXXX" value={code} onChange={(e) => setCode(e.target.value)} />
        <button className="btn-ghost" onClick={go}>{t('recoverBtn')}</button>
        {rec && <><div>{t('saveRecovery')}</div><div className="text-xl font-bold tracking-wider select-all" dir="ltr">{rec}</div><button className="btn-ghost" onClick={onDone}>OK</button></>}
        {err && <div role="alert" className="text-warn">{err}</div>}
      </div>
    </details>
  );
}
