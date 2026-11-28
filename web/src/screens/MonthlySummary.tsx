import { useEffect, useState } from 'react';
import { db } from '../db';
import { useLiveQuery } from '../live';
import { sessionOf } from '../api';
import { Key, useT } from '../i18n';
import { Conn, localDay } from '../conn';

const REASONS = ['leave', 'sick', 'training', 'duty', 'other'] as const;
interface Tally { id: string; name: string; designation?: string; present: number; late: number; absent: number; notMarked: number; why: Record<string, number> }

/** Per teacher, per month: days present, late, absent (by reason) and days not marked. Working days are the days on which attendance was recorded at all. */
export function MonthlySummary({ conn }: { conn: Conn }) {
  const { t } = useT();
  const sess = sessionOf(conn.token);
  const isAeo = sess?.role === 'aeo';
  const rows = useLiveQuery(() => db.records.toArray(), []);
  const schools = rows.filter((r) => r.table === 'Schools' && !r.deleted).map((r) => ({ emis: r.key.split('|')[0], name: (r.data as { basic: { name: string } }).basic.name }));
  const [emis, setEmis] = useState(isAeo ? '' : sess?.emis ?? ''), [month, setMonth] = useState(localDay().slice(0, 7));
  useEffect(() => { if (!emis && schools[0]) setEmis(schools[0].emis); }, [schools.length]); // eslint-disable-line

  const pre = `${emis}|${month}`;
  const checks = rows.filter((r) => r.table === 'CheckIns' && !r.deleted && r.key.startsWith(pre + '-')).map((r) => r.data as { staffId: string; name: string; day: string; late?: boolean });
  const pres = rows.filter((r) => r.table === 'StaffPresence' && !r.deleted && r.key.startsWith(pre + '-')).map((r) => ({ day: r.key.split('|')[1], d: r.data as { absent?: { id?: string; name: string; reason: string }[] } }));
  const days = [...new Set([...checks.map((c) => c.day), ...pres.map((p) => p.day)])].sort();

  // Everyone on the staff list, plus anyone who appears in the month's records (so a teacher who has since left still shows).
  const people = new Map<string, { name: string; designation?: string }>();
  rows.filter((r) => r.table === 'Staff' && r.key.startsWith(emis + '|') && !r.deleted).forEach((r) => people.set(r.key.slice(emis.length + 1), r.data as { name: string; designation?: string }));
  checks.forEach((c) => { if (!people.has(c.staffId)) people.set(c.staffId, { name: c.name }); });
  pres.forEach((p) => (p.d.absent ?? []).forEach((a) => { const id = a.id ? a.id.slice(emis.length + 1) : a.name; if (!people.has(id)) people.set(id, { name: a.name }); }));

  const list: Tally[] = [...people.entries()].map(([id, p]) => {
    const x: Tally = { id, name: p.name, designation: p.designation, present: 0, late: 0, absent: 0, notMarked: 0, why: {} };
    for (const day of days) {
      const c = checks.find((k) => k.staffId === id && k.day === day);
      const pr = pres.find((q) => q.day === day);
      if (c) { x.present++; if (c.late) x.late++; continue; }
      const gone = pr?.d.absent?.find((a) => (a.id ? a.id.slice(emis.length + 1) : a.name) === id);
      if (gone) { x.absent++; x.why[gone.reason] = (x.why[gone.reason] ?? 0) + 1; } else if (pr) x.present++; else x.notMarked++;
    }
    return x;
  }).sort((a, b) => a.name.localeCompare(b.name));

  function csv() {
    const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const head = ['Teacher', 'Designation', 'Present', 'Late', 'Absent', ...REASONS.map((r) => r[0].toUpperCase() + r.slice(1)), 'Not marked', 'Working days'];
    const lines = [head.map(q).join(',')].concat(list.map((x) => [x.name, x.designation ?? '', x.present, x.late, x.absent, ...REASONS.map((r) => x.why[r] ?? 0), x.notMarked, days.length].map(q).join(',')));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = `monthly-${emis}-${month}.csv`; a.click(); URL.revokeObjectURL(a.href);
  }
  if (schools.length === 0) return <div className="card">{t('noSchools')}</div>;
  const num = (label: string, v: number, cls = '') => <div><div className={`text-xl font-bold ${cls}`}>{v}</div><div className="text-[11px] leading-tight">{label}</div></div>;
  return (
    <div className="card">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        {isAeo && schools.length > 1
          ? <select aria-label={t('schools')} className="field w-full min-w-0 sm:flex-1" value={emis} onChange={(e) => setEmis(e.target.value)}>{schools.map((s) => <option key={s.emis} value={s.emis}>{s.name}</option>)}</select>
          : <b>{schools.find((s) => s.emis === emis)?.name}</b>}
        <input aria-label={t('month')} type="month" className="field w-full min-w-0 sm:w-auto" value={month} max={localDay().slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} />
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm">{t('workDays')}: <b>{days.length}</b></span>
        {days.length > 0 && <button className="btn-ghost !min-h-[40px] text-sm" onClick={csv}>{t('csv')}</button>}
      </div>
      {days.length === 0 ? <div className="text-sm">{t('noMarkedDays')}</div> : list.map((x) => (
        <div key={x.id} className="border-t border-line pt-2 flex flex-col gap-1">
          <div className="text-sm"><div className="font-semibold">{x.name}</div>{x.designation && <div className="text-xs text-[#4b5b53]">{x.designation}</div>}</div>
          <div className="grid grid-cols-4 text-center rounded-xl bg-page py-2">
            {num(t('present'), x.present, 'text-brand')}{num(t('lateN'), x.late, x.late ? 'text-warn' : '')}{num(t('totalAbsent'), x.absent, x.absent ? 'text-warn' : '')}{num(t('notMarked'), x.notMarked)}
          </div>
          {x.absent > 0 && <div className="text-xs text-[#4b5b53]">{REASONS.filter((r) => x.why[r]).map((r) => `${t(r as Key)} ${x.why[r]}`).join(' · ')}</div>}
        </div>
      ))}
    </div>
  );
}
