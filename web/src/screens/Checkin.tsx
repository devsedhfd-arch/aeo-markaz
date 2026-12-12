import { store } from '../store';
import { useEffect, useRef, useState } from 'react';
import { call, deviceId, sessionOf, shortId } from '../api';
import { db, getMeta, setMeta } from '../db';
import { useLiveQuery } from '../live';
import { compressImage } from '../sync';
import { Key, useT } from '../i18n';
import { Conn, localDay } from '../conn';
import { hhmm, MAX_PHOTO_AGE_MS, position, saveCheckIn } from '../checkin';

type DevStatus = 'none' | 'pending' | 'approved' | 'revoked';
interface Device { emis: string; deviceId: string; label: string; status: DevStatus; requestedAt: number }
interface CheckIn { staffId: string; name: string; at: string; late: boolean }

export function CheckinScreen({ conn }: { conn: Conn }) {
  const { t } = useT();
  const s = conn.token ? sessionOf(conn.token) : null;
  if (!s) return <div className="card">{t('signInHead')}</div>;
  return s.role === 'aeo' ? <AeoDevices conn={conn} /> : <HeadCheckin conn={conn} emis={s.emis!} />;
}

function AeoDevices({ conn }: { conn: Conn }) {
  const { t } = useT();
  const [list, setList] = useState<Device[]>([]), [err, setErr] = useState('');
  const load = async () => {
    try { setList(await call<Device[]>(conn.url, { action: 'device.list', token: conn.token })); setErr(''); } catch (e) { setErr(conn.friendlyErr(e)); }
  };
  useEffect(() => { void load(); }, []); // eslint-disable-line
  const decide = async (d: Device, decision: 'approve' | 'revoke') => {
    try { await call(conn.url, { action: 'device.decide', token: conn.token, emis: d.emis, deviceId: d.deviceId, decision }); await load(); } catch (e) { setErr(conn.friendlyErr(e)); }
  };
  return (
    <div className="card">
      <b>{t('devices')}</b>
      {err && <div role="alert" className="text-warn text-sm">{err}</div>}
      {list.length === 0 && !err && <div className="text-sm">{t('noDevices')}</div>}
      {list.map((d) => (
        <div key={d.emis + d.deviceId} className="border-t border-line pt-2 flex items-center justify-between gap-2">
          <div className="text-sm"><div>{d.emis}</div><div className="text-[#4b5b53]">{d.label} · {t(d.status as Key)}</div></div>
          <div className="flex gap-2">
            {d.status !== 'approved' && <button className="btn !min-h-[40px] !px-3" onClick={() => decide(d, 'approve')}>{t('approve')}</button>}
            {d.status !== 'revoked' && <button className="btn-ghost !min-h-[40px] !px-3" onClick={() => decide(d, 'revoke')}>{t('revoke')}</button>}
          </div>
        </div>
      ))}
      <button className="btn-ghost" onClick={() => void load()}>{t('regCheck')}</button>
    </div>
  );
}

function HeadCheckin({ conn, emis }: { conn: Conn; emis: string }) {
  const { t } = useT();
  const id = deviceId();
  const [status, setStatus] = useState<DevStatus>('none'), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const [lateAfter, setLateAfter] = useState(store.getItem('lateAfter') || '08:00');
  const [target, setTarget] = useState<{ id: string; name: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const day = localDay();
  const rows = useLiveQuery(() => db.records.toArray(), []);
  const staff = rows.filter((r) => r.table === 'Staff' && r.key.startsWith(emis + '|') && !r.deleted)
    .map((r) => ({ id: r.key.slice(9), ...(r.data as { name: string; designation?: string }) }));
  const done: Record<string, CheckIn> = {};
  rows.filter((r) => r.table === 'CheckIns' && !r.deleted && r.key.startsWith(`${emis}|${day}|`)).forEach((r) => { const d = r.data as CheckIn; done[d.staffId] = d; });

  // The last answer from the server is remembered, so an approved phone keeps working with no signal.
  useEffect(() => { void getMeta<DevStatus>('devStatus:' + id, 'none').then(setStatus); }, [id]);
  const setSt = (v: DevStatus) => { setStatus(v); void setMeta('devStatus:' + id, v); };

  async function ask(register: boolean) {
    if (!conn.online) return setErr(t('regOnline'));
    setBusy(true); setErr('');
    try {
      const label = ((/\(([^)]*)\)/.exec(navigator.userAgent)?.[1] ?? 'Phone').slice(0, 44) + ' #' + shortId());
      const r = register ? await call<{ status: DevStatus }>(conn.url, { action: 'device.register', token: conn.token, deviceId: id, label })
        : await call<{ status: DevStatus }>(conn.url, { action: 'device.status', token: conn.token, deviceId: id });
      setSt(r.status);
    } catch (e) { setErr(conn.friendlyErr(e)); } finally { setBusy(false); }
  }
  useEffect(() => { if (conn.online && status !== 'approved') void ask(false); }, [conn.online]); // eslint-disable-line

  async function onPhoto(f: File | undefined) {
    const who = target; setTarget(null);
    if (!f) return;
    if (!who) return setErr(t('tapAgain'));
    if (Date.now() - f.lastModified > MAX_PHOTO_AGE_MS) return setErr(t('freshOnly'));
    setErr('');
    try {
      const [blob, pos] = await Promise.all([compressImage(f), position()]);
      await saveCheckIn({ emis, deviceId: id, staff: who, blob, lateAfter, method: 'manual', pos });
      conn.flash(`${t('checkedIn')} · ${who.name}`);
      void conn.sync();
    } catch (e) { setErr(`${t('photoFailed')} (${(e as Error).message})`); }
  }
  const pick = (s: { id: string; name: string }) => { setTarget(s); setTimeout(() => file.current?.click(), 0); };

  if (status !== 'approved') {
    return (
      <div className="card">
        <b>{t('regNeeded')}</b>
        {status === 'pending' && <div className="text-sm">{t('regPending')}</div>}
        {status === 'revoked' && <div role="alert" className="text-warn text-sm">{t('regRevoked')}</div>}
        {err && <div role="alert" className="text-warn text-sm">{err}</div>}
        {status === 'none' && <button className="btn" disabled={busy} onClick={() => void ask(true)}>{t('regPhone')}</button>}
        {status !== 'revoked' && status !== 'none' && <button className="btn-ghost" disabled={busy} onClick={() => void ask(false)}>{t('regCheck')}</button>}
      </div>
    );
  }
  return (
    <div className="card">
      <label className="flex items-center justify-between gap-3 min-w-0">{t('lateAfter')}
        <input type="time" className="field min-w-0 w-36 shrink" value={lateAfter} onChange={(e) => { setLateAfter(e.target.value); store.setItem('lateAfter', e.target.value); }} />
      </label>
      <input ref={file} type="file" accept="image/*" capture="user" hidden onChange={(e) => { void onPhoto(e.target.files?.[0]); e.target.value = ''; }} />
      {err && <div role="alert" className="text-warn text-sm">{err}</div>}
      {staff.length === 0 && <div className="text-sm">{t('noAbsent')}</div>}
      {staff.map((m) => {
        const c = done[m.id];
        return (
          <div key={m.id} className="border-t border-line pt-2 flex items-center justify-between gap-2">
            <div className="text-sm"><div>{m.name}</div>
              <div className={c ? (c.late ? 'text-warn' : 'text-brand') : 'text-[#4b5b53]'}>
                {c ? `${c.late ? t('late') : t('here')} · ${hhmm(new Date(c.at))}` : t('notYet')}</div></div>
            <button className={c ? 'btn-ghost !min-h-[40px] !px-3' : 'btn !min-h-[40px] !px-3'} onClick={() => pick(m)}>{c ? t('retake') : t('takePhoto')}</button>
          </div>
        );
      })}
    </div>
  );
}
