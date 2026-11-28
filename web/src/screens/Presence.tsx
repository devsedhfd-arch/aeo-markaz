import { useEffect, useRef, useState } from 'react';
import { db } from '../db';
import { useLiveQuery } from '../live';
import { queueRecord } from '../sync';
import { Key, useT } from '../i18n';
import { Conn, localDay } from '../conn';
import { sessionOf } from '../api';

const REASONS: { id: string; k: Key }[] = [{ id: 'leave', k: 'leave' }, { id: 'sick', k: 'sick' }, { id: 'training', k: 'training' }, { id: 'duty', k: 'duty' }, { id: 'other', k: 'other' }];

/** Head's day list: camera check-ins show as present (no manual Present). Teachers without one are absent, and the head gives a reason. */
export function PresenceScreen({ conn }: { conn: Conn }) {
  const { t } = useT();
  const rows = useLiveQuery(() => db.records.toArray(), []);
  const mine = sessionOf(conn.token)?.emis; // a head sees only their own school, whatever else is stored on this phone
  const schools = rows.filter((r) => r.table === 'Schools' && !r.deleted && (!mine || r.key.startsWith(mine + '|'))).map((r) => ({ emis: r.key.split('|')[0], name: (r.data as { basic: { name: string } }).basic.name }));
  const [emis, setEmis] = useState(''), [day, setDay] = useState(localDay());
  const [absent, setAbsent] = useState<Record<string, string>>({}); // teacher id -> reason ('' until chosen)
  const [err, setErr] = useState(''), [ok, setOk] = useState(false);
  const touched = useRef(false);
  useEffect(() => { if (!emis && schools[0]) setEmis(schools[0].emis); }, [schools.length]); // eslint-disable-line

  const staff = rows.filter((r) => r.table === 'Staff' && r.key.startsWith(emis + '|') && !r.deleted).map((r) => ({ id: r.key, ...(r.data as { name: string; designation?: string }) }));
  const camera = new Set(rows.filter((r) => r.table === 'CheckIns' && !r.deleted && r.key.startsWith(`${emis}|${day}|`)).map((r) => (r.data as { staffId: string }).staffId));
  const existing = rows.find((x) => x.table === 'StaffPresence' && x.key === `${emis}|${day}`)?.data as { absent?: { id?: string; name: string; reason: string }[] } | undefined;

  useEffect(() => { touched.current = false; setOk(false); setErr(''); }, [emis, day]);
  // Reasons come from the saved record; the head only adds them.
  useEffect(() => {
    if (touched.current) return;
    setAbsent(Object.fromEntries((existing?.absent ?? []).map((a) => [a.id ?? a.name, a.reason])));
  }, [emis, day, staff.length, !!existing]); // eslint-disable-line

  // Presence comes only from the camera. Whoever has no check-in is absent and needs a reason.
  const isIn = (s: { id: string }) => camera.has(s.id.slice(9));
  const working = staff.length, presentN = staff.filter(isIn).length, absentN = working - presentN;

  async function save() {
    const gone = staff.filter((s) => !isIn(s));
    if (gone.some((s) => !absent[s.id])) return setErr(t('pickReasons'));
    await queueRecord(emis, 'StaffPresence', day, { working, present: presentN, absent: gone.map((s) => ({ id: s.id, name: s.name, reason: absent[s.id] })) });
    setErr(''); setOk(true); touched.current = false;
    conn.flash(conn.online ? t('savedSending') : t('savedOffline'));
    window.scrollTo({ top: 0, behavior: 'smooth' });
    void conn.sync();
  }
  if (schools.length === 0) return <div className="card">{t('noSchools')}</div>;
  return (
    <div className="card">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        {schools.length > 1
          ? <select aria-label={t('schools')} className="field w-full min-w-0 sm:flex-1" value={emis} onChange={(e) => setEmis(e.target.value)}>{schools.map((s) => <option key={s.emis} value={s.emis}>{s.name}</option>)}</select>
          : <b>{schools[0].name}</b>}
        <input aria-label={t('date')} type="date" className="field w-full min-w-0 sm:w-auto" value={day} max={localDay()} onChange={(e) => setDay(e.target.value)} />
      </div>
      <div className="grid grid-cols-3 text-center rounded-xl bg-page py-2">
        <div><div className="text-2xl font-bold text-brand">{presentN}</div><div className="text-xs">{t('present')}</div></div>
        <div><div className="text-2xl font-bold text-warn">{absentN}</div><div className="text-xs">{t('absent')}</div></div>
        <div><div className="text-2xl font-bold">{working}</div><div className="text-xs">{t('working')}</div></div>
      </div>
      {staff.map((s) => {
        const inn = isIn(s);
        return (
          <div key={s.id} className="border-t border-line pt-2 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm min-w-0"><div className="truncate">{s.name}</div>{s.designation && <div className="text-xs text-[#4b5b53] truncate">{s.designation}</div>}</div>
              <span className={`shrink-0 text-sm font-semibold ${inn ? 'text-brand' : 'text-warn'}`}>{inn ? '✓ ' + t('present') : t('absent')}</span>
            </div>
            {!inn && (
              <div className="flex flex-wrap gap-2" role="group" aria-label={t('reason')}>
                {REASONS.map((r) => (
                  <button key={r.id} aria-pressed={absent[s.id] === r.id} className={`rounded-full px-3 min-h-[36px] text-sm border ${absent[s.id] === r.id ? 'bg-warn text-white border-warn' : 'bg-white border-line'}`}
                    onClick={() => { touched.current = true; setOk(false); setErr(''); setAbsent((a) => ({ ...a, [s.id]: r.id })); }}>{t(r.k)}</button>
                ))}
              </div>
            )}
          </div>
        );
      })}
      <div className="text-xs text-[#4b5b53]">{t('byCamera')}</div>
      {err && <div role="alert" className="text-warn text-sm">{err}</div>}
      <button className="btn" onClick={save}>{t('save')}</button>
      {ok && <div role="status" className="text-brand font-semibold">{conn.pending > 0 ? t('savedOffline') : t('sent')}</div>}
    </div>
  );
}
