import { useEffect, useState } from 'react';
import { db } from '../db';
import { useLiveQuery } from '../live';
import { Key, useT } from '../i18n';
import { localDay } from '../conn';
import { minutesLate } from '../checkin';

interface CheckIn { staffId: string; at: string; late: boolean; lateAfter?: string; lat?: number; lon?: number; acc?: number; thumb?: string; method?: string }
interface Row { id: string; name: string; designation?: string; status: 'present' | 'absent' | 'none'; at?: Date; remark: string; thumb?: string; lat?: number; lon?: number; late?: boolean }
const REASON_KEY: Record<string, Key> = { leave: 'leave', sick: 'sick', training: 'training', duty: 'duty', other: 'other' };

/** The AEO's view of a day: who is here, when, how late, and a small picture with the place. Nothing to edit. */
export function AttendanceReport({ conn }: { conn: { syncing: boolean; sync: (manual?: boolean) => Promise<unknown> } }) {
  const { t } = useT();
  const rows = useLiveQuery(() => db.records.toArray(), []);
  const schools = rows.filter((r) => r.table === 'Schools' && !r.deleted).map((r) => ({ emis: r.key.split('|')[0], name: (r.data as { basic: { name: string } }).basic.name }));
  const [emis, setEmis] = useState(''), [day, setDay] = useState(localDay());
  useEffect(() => { if (!emis && schools[0]) setEmis(schools[0].emis); }, [schools.length]); // eslint-disable-line

  const checks: Record<string, CheckIn> = {};
  rows.filter((r) => r.table === 'CheckIns' && !r.deleted && r.key.startsWith(`${emis}|${day}|`)).forEach((r) => { const d = r.data as CheckIn; checks[d.staffId] = d; });
  const pres = rows.find((r) => r.table === 'StaffPresence' && !r.deleted && r.key === `${emis}|${day}`)?.data as { absent?: { id?: string; name: string; reason: string }[] } | undefined;
  const absentBy = new Map((pres?.absent ?? []).map((a) => [a.id ?? a.name, a.reason]));

  const list: Row[] = rows.filter((r) => r.table === 'Staff' && r.key.startsWith(emis + '|') && !r.deleted).map((r): Row => {
    const s = r.data as { name: string; designation?: string }, id = r.key.slice(9), c = checks[id];
    const base = { id, name: s.name, designation: s.designation };
    if (c) {
      const at = new Date(c.at), n = minutesLate(at, c.lateAfter || '08:00');
      return { ...base, status: 'present', at, late: c.late, remark: c.late ? `${t('lateN')} · ${n} ${t('min')}` : t('onTime'), thumb: c.thumb, lat: c.lat, lon: c.lon };
    }
    if (pres) {
      const reason = absentBy.get(r.key) ?? absentBy.get(s.name);
      if (reason === undefined) return { ...base, status: 'present', remark: t('byHead') };
      const key = REASON_KEY[reason];
      return { ...base, status: 'absent', remark: key ? t(key) : '' };
    }
    return { ...base, status: 'none', remark: '' };
  });
  const n = (f: (r: Row) => boolean) => list.filter(f).length;
  const presentN = n((r) => r.status === 'present'), lateN = n((r) => !!r.late), absentN = n((r) => r.status === 'absent'), noneN = n((r) => r.status === 'none');

  function csv() {
    const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [['Teacher', 'Status', 'Time', 'Remarks', 'Latitude', 'Longitude'].map(q).join(',')].concat(list.map((r) =>
      [r.name, r.status === 'present' ? 'Present' : r.status === 'absent' ? 'Absent' : 'Not marked', r.at ? r.at.toLocaleTimeString() : '', r.remark, r.lat ?? '', r.lon ?? ''].map(q).join(',')));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = `attendance-${emis}-${day}.csv`; a.click(); URL.revokeObjectURL(a.href);
  }
  if (schools.length === 0) return <div className="card">{t('noSchools')}</div>;
  const chip = (text: string, num: number, cls: string) => <div><div className={`text-2xl font-bold ${cls}`}>{num}</div><div className="text-xs">{text}</div></div>;
  const statusText = (r: Row) => (r.status === 'present' ? t('present') : r.status === 'absent' ? t('absent') : t('notMarked'));
  const statusCls = (r: Row) => (r.status === 'present' ? 'text-brand font-semibold' : r.status === 'absent' ? 'text-warn font-semibold' : 'text-[#4b5b53]');
  const timeText = (r: Row) => (r.at ? r.at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—');
  const photo = (r: Row) => r.status === 'present' && r.at ? (
    <div className="flex items-center gap-2">
      {r.thumb ? <img src={r.thumb} alt={r.name} width={44} height={44} className="rounded-lg object-cover w-11 h-11 border border-line" /> : <div className="w-11 h-11 rounded-lg bg-page border border-line flex items-center justify-center" aria-hidden>📷</div>}
      {r.lat !== undefined && r.lon !== undefined
        ? <a className="text-xs underline text-brand whitespace-nowrap" href={`https://www.google.com/maps?q=${r.lat},${r.lon}`} target="_blank" rel="noreferrer">📍 {t('viewMap')}</a>
        : <span className="text-xs text-[#4b5b53]">{t('noLoc')}</span>}
    </div>
  ) : null;
  return (
    <div className="card">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        {schools.length > 1
          ? <select aria-label={t('schools')} className="field w-full min-w-0 sm:flex-1" value={emis} onChange={(e) => setEmis(e.target.value)}>{schools.map((s) => <option key={s.emis} value={s.emis}>{s.name}</option>)}</select>
          : <b>{schools[0].name}</b>}
        <input aria-label={t('date')} type="date" className="field w-full min-w-0 sm:w-auto" value={day} max={localDay()} onChange={(e) => setDay(e.target.value)} />
      </div>
      <button className="btn-ghost w-full mt-2 disabled:opacity-60" disabled={conn.syncing} onClick={() => void conn.sync(true)}>{conn.syncing ? '⏳ ' + t('syncing') : '🔄 ' + t('syncNow')}</button>
      <div className="grid grid-cols-4 text-center rounded-xl bg-page py-2">
        {chip(t('present'), presentN, 'text-brand')}{chip(t('lateN'), lateN, 'text-warn')}{chip(t('absent'), absentN, 'text-warn')}{chip(t('notMarked'), noneN, '')}
      </div>
      {/* Phone: one compact card per teacher, nothing to scroll sideways. */}
      <div className="sm:hidden flex flex-col">
        {list.map((r) => (
          <div key={r.id} className="border-b border-line py-2 flex items-start gap-3">
            {r.status === 'present' && r.at
              ? (r.thumb ? <img src={r.thumb} alt={r.name} width={48} height={48} className="rounded-lg object-cover w-12 h-12 border border-line shrink-0" /> : <div className="w-12 h-12 rounded-lg bg-page border border-line flex items-center justify-center shrink-0" aria-hidden>📷</div>)
              : <div className="w-12 h-12 rounded-lg bg-page border border-line flex items-center justify-center shrink-0 text-[#4b5b53]" aria-hidden>—</div>}
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-sm">{r.name}</div>
              {r.designation && <div className="text-xs text-[#4b5b53]">{r.designation}</div>}
              <div className={`text-sm mt-0.5 ${r.late ? 'text-warn font-semibold' : ''}`}>{r.remark || ''}</div>
              {r.status === 'present' && r.at && (r.lat !== undefined && r.lon !== undefined
                ? <a className="text-xs underline text-brand" href={`https://www.google.com/maps?q=${r.lat},${r.lon}`} target="_blank" rel="noreferrer">📍 {t('viewMap')}</a>
                : <span className="text-xs text-[#4b5b53]">{t('noLoc')}</span>)}
            </div>
            <div className="text-end shrink-0">
              <div className={`text-sm ${statusCls(r)}`}>{statusText(r)}</div>
              <div className="text-xs text-[#4b5b53]">{timeText(r)}</div>
            </div>
          </div>
        ))}
      </div>
      <div className="hidden sm:block overflow-x-auto -mx-2">
        <table className="w-full text-sm min-w-[600px]">
          <thead><tr className="text-start text-xs text-[#4b5b53] border-b border-line">
            {(['colTeacher', 'colStatus', 'colTime', 'colRemarks', 'colPhoto'] as Key[]).map((k) => <th key={k} className="text-start font-semibold px-2 py-2">{t(k)}</th>)}
          </tr></thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.id} className="border-b border-line align-middle">
                <td className="px-2 py-2"><div className="font-semibold">{r.name}</div>{r.designation && <div className="text-xs text-[#4b5b53]">{r.designation}</div>}</td>
                <td className="px-2 py-2"><span className={statusCls(r)}>{statusText(r)}</span></td>
                <td className="px-2 py-2 whitespace-nowrap">{timeText(r)}</td>
                <td className={`px-2 py-2 whitespace-nowrap ${r.late ? 'text-warn font-semibold' : ''}`}>{r.remark || '—'}</td>
                <td className="px-2 py-2">{photo(r) ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button className="btn-ghost" onClick={csv}>{t('csv')}</button>
    </div>
  );
}
