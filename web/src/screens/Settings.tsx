import { store } from '../store';
import { useEffect, useState } from 'react';
import { call, sessionOf } from '../api';
import { useT } from '../i18n';
import { Conn } from '../conn';
import { PinMaker, TotpSetup } from './Account';
import { gb, useUsage } from '../storage';

/** AEO only: sync, linking the authenticator app, and PINs for school heads. */
export function Settings({ conn }: { conn: Conn }) {
  const { t } = useT();
  const guest = !!sessionOf(conn.token)?.guest;
  const [totpOn, setTotpOn] = useState<boolean | null>(null);
  useEffect(() => { call<{ totp?: boolean }>(conn.url, { action: 'ping' }, 15000).then((p) => setTotpOn(!!p.totp)).catch(() => setTotpOn(null)); }, [conn.url]);
  return (
    <div className="card">
      <button className="btn-ghost disabled:opacity-60" disabled={conn.syncing} onClick={() => void conn.sync(true)}>{conn.syncing ? '⏳ ' + t('syncing') : t('syncNow')}</button>
      {conn.msg && <div className="text-sm">{conn.msg}</div>}
      {conn.error && <div role="alert" className="text-sm text-warn font-semibold">{conn.error}</div>}
      {!guest && totpOn === false && <TotpSetup conn={conn} onLinked={() => setTotpOn(true)} />}
      {!guest && totpOn && <div className="text-sm text-brand">✓ {t('authLinked')}</div>}
      <PinMaker conn={conn} />
      {!guest && <DmoCard conn={conn} />}
      {!guest && <AccountCard conn={conn} />}
      {!guest && <PhotoCleanup conn={conn} />}
    </div>
  );
}

/** Check-in photos fill the AEO's Drive. This trashes the old ones; the attendance records stay. Never newer than 7 days. */
function PhotoCleanup({ conn }: { conn: Conn }) {
  const { t } = useT();
  const [tick, setTick] = useState(0);
  const usage = useUsage(conn, true, tick);
  const [days, setDays] = useState(30), [sure, setSure] = useState(false), [busy, setBusy] = useState(false), [res, setRes] = useState(''), [err, setErr] = useState('');
  async function run() {
    setBusy(true); setErr(''); setRes('');
    try {
      let folders = 0, files = 0;
      for (let i = 0; i < 40; i++) {
        const r = await call<{ folders: number; files: number; more: boolean }>(conn.url, { action: 'photo.cleanup', token: conn.token, days }, 120000);
        folders += r.folders; files += r.files;
        if (!r.more) break;
      }
      setRes(`${folders} / ${files} · ${t('psDone')}`); setTick((x) => x + 1);
    } catch (e) { setErr(conn.friendlyErr(e)); } finally { setBusy(false); setSure(false); }
  }
  return (
    <div className="border-t border-line pt-3 flex flex-col gap-2">
      <b>{t('psTitle')}</b>
      {usage && (
        <div className="flex flex-col gap-1">
          <div className="text-sm">{t('stUsed')}: <b>{gb(usage.used)} GB</b> {t('stOf')} {gb(usage.cap)} GB</div>
          <div className="h-2 rounded bg-line overflow-hidden"><div className={usage.level === 'ok' ? 'h-2 bg-brand' : 'h-2 bg-warn'} style={{ width: Math.min(100, (usage.used / usage.cap) * 100) + '%' }} /></div>
          {usage.level !== 'ok' && <div role="alert" className="text-sm text-warn font-semibold">{usage.level === 'urgent' ? t('stUrgent') : t('stWarn')}</div>}
        </div>
      )}
      <div className="text-xs text-[#4b5b53]">{t('psHint')}</div>
      <label className="flex items-center justify-between gap-3 text-sm">{t('psKeep')}
        <select className="field !w-auto" value={days} onChange={(e) => { setDays(Number(e.target.value)); setSure(false); }}>
          {[7, 14, 30, 60, 90].map((d) => <option key={d} value={d}>{d} {t('psDays')}{d === 7 ? ' (min)' : ''}</option>)}
        </select>
      </label>
      {!sure
        ? <button className="btn-ghost" disabled={busy || !conn.online} onClick={() => setSure(true)}>🗑️ {t('psDelete')}</button>
        : (
          <div className="flex flex-col gap-2">
            <div className="text-sm font-semibold text-warn">{t('psSure')} {days} {t('psDays')}?</div>
            <div className="flex gap-2">
              <button className="btn flex-1 disabled:opacity-60" disabled={busy} onClick={() => void run()}>{busy ? t('psWorking') : t('psYes')}</button>
              <button className="btn-ghost flex-1" disabled={busy} onClick={() => setSure(false)}>{t('stCancel')}</button>
            </div>
          </div>
        )}
      {res && <div role="status" className="text-sm text-brand font-semibold">{res}</div>}
      {err && <div role="alert" className="text-sm text-warn font-semibold">{err}</div>}
    </div>
  );
}

/** The owner changes the AEO username or password. */
function AccountCard({ conn }: { conn: Conn }) {
  const { t } = useT();
  const [user, setUser] = useState(''), [pw, setPw] = useState(''), [err, setErr] = useState(''), [ok, setOk] = useState(false);
  useEffect(() => { if (conn.online) call<{ username: string }>(conn.url, { action: 'auth.account', token: conn.token }).then((r) => setUser(r.username)).catch(() => {}); }, [conn.url, conn.online]); // eslint-disable-line
  async function save() {
    setErr(''); setOk(false);
    try {
      const r = await call<{ username: string }>(conn.url, { action: 'auth.account', token: conn.token, update: true, username: user, password: pw });
      setUser(r.username); setPw(''); setOk(true); store.setItem('aeoUser', r.username);
    } catch (e) { setErr(conn.friendlyErr(e)); }
  }
  return (
    <div className="border-t border-line pt-3 flex flex-col gap-2">
      <b>{t('acTitle')}</b>
      <input aria-label="Username" className="field" autoCapitalize="none" placeholder={t('username')} value={user} onChange={(e) => setUser(e.target.value)} />
      <input aria-label="New password" className="field" type="password" autoComplete="new-password" placeholder={t('acNew')} value={pw} onChange={(e) => setPw(e.target.value)} />
      <button className="btn-ghost disabled:opacity-60" disabled={!conn.online} onClick={() => void save()}>{t('acSave')}</button>
      {ok && <div role="status" className="text-sm text-brand font-semibold">{t('acDone')}</div>}
      {err && <div role="alert" className="text-sm text-warn">{err}</div>}
    </div>
  );
}

/** The CMO gives the DMO a read-only login: a code (D01) and a PIN shown once. The DMO sees reports only. */
function DmoCard({ conn }: { conn: Conn }) {
  const { t } = useT();
  const [name, setName] = useState(''), [made, setMade] = useState<{ code: string; pin: string } | null>(null), [err, setErr] = useState('');
  const [list, setList] = useState<{ code: string; name: string; active: boolean }[]>([]);
  const load = () => call<{ code: string; name: string; active: boolean }[]>(conn.url, { action: 'guest.list', token: conn.token }, 20000).then((r) => setList(r.filter((x) => x.code.startsWith('D')))).catch(() => undefined);
  useEffect(() => { void load(); }, [conn.url]);
  async function make() {
    setErr(''); setMade(null);
    if (!name.trim()) return setErr(t('gsName'));
    try { const r = await call<{ code: string; pin: string }>(conn.url, { action: 'guest.issue', token: conn.token, name: name.trim(), viewer: true }, 60000); setMade(r); setName(''); void load(); }
    catch (e) { setErr(conn.friendlyErr(e)); }
  }
  async function revoke(code: string) {
    try { await call(conn.url, { action: 'guest.revoke', token: conn.token, code }, 20000); void load(); } catch (e) { setErr(conn.friendlyErr(e)); }
  }
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-3">
      <b>{t('dmoTitle')}</b>
      <div className="text-sm text-[#4b5b53]">{t('dmoHint')}</div>
      <input className="field" aria-label="DMO name" placeholder={t('dmoNamePh')} value={name} onChange={(e) => setName(e.target.value)} />
      <button className="btn" onClick={() => void make()}>{t('dmoMake')}</button>
      {made && <div className="card !bg-[#EEF7F1]"><div className="text-sm">{t('dmoNew')}</div><div className="text-xl font-bold tracking-wider select-all" dir="ltr">{made.code} · {made.pin}</div></div>}
      {err && <div role="alert" className="text-sm text-warn font-semibold">{err}</div>}
      {list.map((g) => (
        <div key={g.code} className="flex items-center justify-between text-sm"><span dir="ltr">{g.code} · {g.name}{g.active ? '' : ' ✗'}</span>
          {g.active && <button className="btn-ghost !min-h-[36px] !px-3" onClick={() => void revoke(g.code)}>{t('dmoRevoke')}</button>}</div>
      ))}
    </div>
  );
}
