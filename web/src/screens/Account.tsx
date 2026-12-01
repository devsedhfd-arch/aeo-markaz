import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { call, EXPECTED_SERVER_MAJOR_MINOR, sessionOf } from '../api';
import { db } from '../db';
import { useLiveQuery } from '../live';
import { versionProblem } from '../messages';
import { useT } from '../i18n';
import { Conn } from '../conn';

export function LoginPage({ conn }: { conn: Conn }) {
  const { t, lang } = useT();
  const [custom, setCustom] = useState(''), url = custom || conn.url;
  const [role, setRole] = useState<'aeo' | 'head' | 'teacher'>((['aeo', 'teacher'].includes(localStorage.getItem('role') ?? '') ? localStorage.getItem('role') : 'head') as 'aeo' | 'head' | 'teacher');
  const [tid, setTid] = useState(localStorage.getItem('tid') ?? '');
  const [emis, setEmis] = useState(localStorage.getItem('emis') ?? ''), [secret, setSecret] = useState(''), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false);
  const [totpOn, setTotpOn] = useState(false);
  useEffect(() => {
    if (!url || !conn.online) return;
    call<{ totp?: boolean }>(url, { action: 'ping' }, 15000).then((p) => setTotpOn(!!p.totp)).catch(() => undefined);
  }, [url, conn.online]);

  async function signIn() {
    setBusy(true); setMsg('');
    try {
      const p = await call<{ version?: string; missingTabs?: string[]; totp?: boolean }>(url, { action: 'ping' }, 15000);
      if (p.missingTabs?.length) return setMsg(`Setup incomplete: missing tabs ${p.missingTabs.join(', ')}. In Apps Script run setupSheets.`);
      const v = versionProblem(p.version, EXPECTED_SERVER_MAJOR_MINOR, lang); if (v) return setMsg(v);
      setTotpOn(!!p.totp);
      const r = role === 'aeo'
        ? await call<{ token: string }>(url, { action: 'auth.login', ...(p.totp ? { code: secret.trim() } : { passphrase: secret }) })
        : role === 'teacher'
          ? await call<{ token: string }>(url, { action: 'auth.teacherLogin', emis: emis.trim(), tid: tid.trim().toUpperCase(), pin: secret.trim() })
          : await call<{ token: string }>(url, { action: 'auth.headLogin', emis: emis.trim(), pin: secret.trim() });
      localStorage.setItem('role', role); if (role !== 'aeo') localStorage.setItem('emis', emis.trim()); if (role === 'teacher') localStorage.setItem('tid', tid.trim().toUpperCase());
      await conn.saveAuth(url, r.token); setSecret('');
    } catch (e) { setMsg(conn.friendlyErr(e)); } finally { setBusy(false); }
  }
  const pick = (r: 'aeo' | 'head' | 'teacher') => { setRole(r); setSecret(''); setMsg(''); };
  const seg = (on: boolean) => `flex-1 rounded-xl min-h-[48px] font-semibold border ${on ? 'bg-brand text-white border-brand' : 'bg-white text-brand border-line'}`;
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); void signIn(); }}>
      <div className="flex gap-2" role="group">
        <button type="button" aria-pressed={role === 'head'} className={seg(role === 'head')} onClick={() => pick('head')}>{t('roleHead')}</button>
        <button type="button" aria-pressed={role === 'teacher'} className={seg(role === 'teacher')} onClick={() => pick('teacher')}>{t('roleTeacher')}</button>
        <button type="button" aria-pressed={role === 'aeo'} className={seg(role === 'aeo')} onClick={() => pick('aeo')}>AEO</button>
      </div>
      {role === 'teacher' && <input aria-label="Teacher code" className="field" autoCapitalize="characters" placeholder={t('teacherCode')} value={tid} onChange={(e) => setTid(e.target.value)} />}
      {role !== 'aeo' && <input aria-label="School code" className="field" inputMode="numeric" autoComplete="username" placeholder={t('schoolCode')} value={emis} onChange={(e) => setEmis(e.target.value)} />}
      <input aria-label="Passphrase, code or PIN" className="field" type={role === 'aeo' && totpOn ? 'text' : 'password'} inputMode={role === 'aeo' && !totpOn ? 'text' : 'numeric'} autoComplete="one-time-code"
        placeholder={role === 'aeo' ? (totpOn ? t('code6') : 'Passphrase') : 'PIN'} value={secret} onChange={(e) => setSecret(e.target.value)} />
      <button className="btn disabled:opacity-60" type="submit" disabled={busy}>{busy ? '⏳ ' : ''}{t('signIn')}</button>
      {msg && <div role="alert" className="text-sm text-warn font-semibold">{msg}</div>}
      {role === 'aeo' && totpOn && <LostPhone conn={conn} url={url} onDone={() => { setTotpOn(false); setMsg(t('linkAgain')); }} />}
      <details className="text-sm text-[#4b5b53]"><summary>{t('advanced')}</summary>
        <input aria-label="Script URL" className="field mt-2 w-full" placeholder="Apps Script web app URL" value={custom || conn.url} onChange={(e) => setCustom(e.target.value)} />
      </details>
    </form>
  );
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
  if (!schools.length) return null;
  return (
    <div className="border-t border-line pt-3 flex flex-col gap-2">
      <b>{t('makePin')}</b>
      <select aria-label={t('schools')} className="field" value={chosen} onChange={(e) => { setEmis(e.target.value); setPin(''); }}>
        {schools.map((s) => <option key={s.emis} value={s.emis}>{s.name} ({s.emis})</option>)}
      </select>
      <button className="btn-ghost" onClick={make}>{t('makePinBtn')}</button>
      {pin && <div role="status" className="text-sm">{t('pinIs')} <b className="text-2xl tracking-widest">{pin}</b></div>}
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
