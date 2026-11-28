import { useEffect, useRef, useState } from 'react';
import { db } from '../db';
import { useLiveQuery } from '../live';
import { queueRecord } from '../sync';
import { sessionOf } from '../api';
import { useT } from '../i18n';
import { Conn, localDay } from '../conn';

interface ClassAtt { cls: string; enB: number; enG: number; pB: number; pG: number }
interface Enrol { cls: string; boys: number; girls: number; total: number }

const CLASS_NAMES = ['ECE', 'Katchi', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const pct = (p: number, e: number) => (e > 0 ? Math.round((p / e) * 100) : 0);

/** Class-wise student attendance. The head counts the absent students per class (boys and girls); the AEO reads the result. */
export function StudentAttendance({ conn }: { conn: Conn }) {
  const { t } = useT();
  const sess = sessionOf(conn.token);
  const isAeo = sess?.role === 'aeo';
  const rows = useLiveQuery(() => db.records.toArray(), []);
  const schools = rows.filter((r) => r.table === 'Schools' && !r.deleted).map((r) => ({ emis: r.key.split('|')[0], name: (r.data as { basic: { name: string } }).basic.name }));
  const [emis, setEmis] = useState(isAeo ? '' : sess?.emis ?? ''), [day, setDay] = useState(localDay());
  useEffect(() => { if (!emis && schools[0]) setEmis(schools[0].emis); }, [schools.length]); // eslint-disable-line

  const census: Enrol[] = ((rows.find((r) => r.table === 'Schools' && r.key.startsWith(emis + '|') && !r.deleted)?.data as { enrolment?: Enrol[] } | undefined)?.enrolment ?? []);
  // The head's own current strength wins over the census, which is only taken once a year.
  const cur = (rows.find((r) => r.table === 'Enrolment' && r.key === `${emis}|current` && !r.deleted)?.data as { classes?: { cls: string; boys: number; girls: number }[] } | undefined)?.classes;
  const all: Enrol[] = (cur ?? census).map((c) => ({ cls: c.cls, boys: c.boys, girls: c.girls, total: c.boys + c.girls }));
  const enrol: Enrol[] = all.filter((c) => c.total > 0);
  const saved = (rows.find((r) => r.table === 'StudentAtt' && !r.deleted && r.key === `${emis}|${day}`)?.data as { classes?: ClassAtt[] } | undefined)?.classes;

  // Head: absent counts per class, starting from the saved record (or 0 = everyone present).
  const [absent, setAbsent] = useState<Record<string, { b: number; g: number }>>({});
  const touched = useRef(false);
  const [ok, setOk] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<{ cls: string; boys: number; girls: number }[]>([]);
  useEffect(() => { touched.current = false; setOk(false); }, [emis, day]);
  useEffect(() => {
    if (touched.current) return;
    setAbsent(Object.fromEntries(enrol.map((c) => { const s = saved?.find((x) => x.cls === c.cls); return [c.cls, { b: s ? Math.min(c.boys, s.enB - s.pB) : 0, g: s ? Math.min(c.girls, s.enG - s.pG) : 0 }]; })));
  }, [emis, day, JSON.stringify(enrol), !!saved]); // eslint-disable-line

  const bump = (cls: string, who: 'b' | 'g', d: number, max: number) => {
    touched.current = true; setOk(false);
    setAbsent((a) => { const cur = a[cls] ?? { b: 0, g: 0 }; return { ...a, [cls]: { ...cur, [who]: Math.max(0, Math.min(max, cur[who] + d)) } }; });
  };
  async function save() {
    const classes: ClassAtt[] = enrol.map((c) => { const a = absent[c.cls] ?? { b: 0, g: 0 }; return { cls: c.cls, enB: c.boys, enG: c.girls, pB: c.boys - a.b, pG: c.girls - a.g }; });
    await queueRecord(emis, 'StudentAtt', day, { classes });
    touched.current = false; setOk(true);
    conn.flash(conn.online ? t('savedSending') : t('savedOffline'));
    window.scrollTo({ top: 0, behavior: 'smooth' });
    void conn.sync();
  }

  async function saveStrength() {
    await queueRecord(emis, 'Enrolment', 'current', { classes: draft.filter((c) => c.boys + c.girls > 0) });
    setEditing(false); touched.current = false;
    conn.flash(conn.online ? t('savedSending') : t('savedOffline'));
    void conn.sync();
  }
  const startEdit = () => { setDraft(all.map((c) => ({ cls: c.cls, boys: c.boys, girls: c.girls }))); setEditing(true); };
  const setNum = (cls: string, who: 'boys' | 'girls', v: string) => setDraft((d) => d.map((c) => (c.cls === cls ? { ...c, [who]: Math.max(0, Math.min(9999, parseInt(v.replace(/\D/g, ''), 10) || 0)) } : c)));
  if (schools.length === 0) return <div className="card">{t('noSchools')}</div>;
  const header = (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
      {isAeo && schools.length > 1
        ? <select aria-label={t('schools')} className="field w-full min-w-0 sm:flex-1" value={emis} onChange={(e) => setEmis(e.target.value)}>{schools.map((s) => <option key={s.emis} value={s.emis}>{s.name}</option>)}</select>
        : <b>{schools.find((s) => s.emis === emis)?.name}</b>}
      <input aria-label={t('date')} type="date" className="field w-full min-w-0 sm:w-auto" value={day} max={localDay()} onChange={(e) => setDay(e.target.value)} />
    </div>
  );
  const chip = (text: string, v: string | number, cls: string) => <div><div className={`text-2xl font-bold ${cls}`}>{v}</div><div className="text-xs">{text}</div></div>;
  if (!isAeo && editing) {
    const have = new Set(draft.map((c) => c.cls));
    return (
      <div className="card">
        <b>{t('stEdit')}</b>
        <div className="text-xs text-[#4b5b53]">{t('stEditHint')}</div>
        {draft.map((c) => (
          <div key={c.cls} className="border-t border-line pt-2 flex items-center justify-between gap-2">
            <span className="font-semibold w-16 shrink-0">{c.cls}</span>
            <label className="flex items-center gap-1 text-sm min-w-0">{t('stBoys')}<input inputMode="numeric" className="field !w-16 min-w-0 text-center" value={c.boys} onChange={(e) => setNum(c.cls, 'boys', e.target.value)} /></label>
            <label className="flex items-center gap-1 text-sm min-w-0">{t('stGirls')}<input inputMode="numeric" className="field !w-16 min-w-0 text-center" value={c.girls} onChange={(e) => setNum(c.cls, 'girls', e.target.value)} /></label>
          </div>
        ))}
        <select aria-label={t('stAddClass')} className="field w-full" value="" onChange={(e) => e.target.value && setDraft((d) => [...d, { cls: e.target.value, boys: 0, girls: 0 }])}>
          <option value="">{t('stAddClass')}</option>
          {CLASS_NAMES.filter((n) => !have.has(n)).map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        <div className="flex gap-2">
          <button className="btn flex-1" onClick={() => void saveStrength()}>{t('stSaveStrength')}</button>
          <button className="btn-ghost flex-1" onClick={() => setEditing(false)}>{t('stCancel')}</button>
        </div>
      </div>
    );
  }
  if (enrol.length === 0) return <div className="card">{header}<div className="text-sm">{t('stNoEnrol')}</div>{!isAeo && <button className="btn" onClick={startEdit}>{t('stEdit')}</button>}</div>;

  // ---------- AEO: read-only report ----------
  if (isAeo) {
    const list = saved ?? [];
    const en = list.reduce((n, c) => n + c.enB + c.enG, 0), pr = list.reduce((n, c) => n + c.pB + c.pG, 0);
    return (
      <div className="card">
        {header}
        <button className="btn-ghost w-full disabled:opacity-60" disabled={conn.syncing} onClick={() => void conn.sync(true)}>{conn.syncing ? '⏳ ' + t('syncing') : '🔄 ' + t('syncNow')}</button>
        {!saved ? <div className="text-sm">{t('stNone')}</div> : (
          <>
            <div className="grid grid-cols-4 text-center rounded-xl bg-page py-2">
              {chip(t('stEnrolled'), en, '')}{chip(t('present'), pr, 'text-brand')}{chip(t('absent'), en - pr, 'text-warn')}{chip(t('stPct'), pct(pr, en) + '%', '')}
            </div>
            <div className="text-sm">
              <div className="grid grid-cols-[1.1fr_1fr_1fr_1fr_0.8fr] gap-1 text-xs font-semibold text-[#4b5b53] border-b border-line pb-1">
                <span>{t('stClass')}</span><span>{t('stBoys')}</span><span>{t('stGirls')}</span><span>{t('present')}/{t('stEnrolled')}</span><span className="text-end">%</span>
              </div>
              {list.map((c) => (
                <div key={c.cls} className="grid grid-cols-[1.1fr_1fr_1fr_1fr_0.8fr] gap-1 py-2 border-b border-line items-center">
                  <b>{c.cls}</b><span>{c.enB ? `${c.pB}/${c.enB}` : '—'}</span><span>{c.enG ? `${c.pG}/${c.enG}` : '—'}</span><span>{c.pB + c.pG}/{c.enB + c.enG}</span>
                  <span className={`text-end font-semibold ${pct(c.pB + c.pG, c.enB + c.enG) < 80 ? 'text-warn' : 'text-brand'}`}>{pct(c.pB + c.pG, c.enB + c.enG)}%</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    );
  }

  // ---------- Head: enter absent counts ----------
  const step = (cls: string, who: 'b' | 'g', max: number, label: string) => {
    const v = absent[cls]?.[who] ?? 0;
    return (
      <div className="flex items-center justify-between gap-2" role="group" aria-label={label}>
        <span className="text-sm">{label} <span className="text-xs text-[#4b5b53]">({max})</span></span>
        <span className="flex items-center gap-1">
          <button aria-label="−" className="btn-ghost !px-0 w-11 min-h-[44px] text-xl" onClick={() => bump(cls, who, -1, max)}>−</button>
          <span className={`w-9 text-center text-lg font-bold ${v > 0 ? 'text-warn' : ''}`}>{v}</span>
          <button aria-label="+" className="btn-ghost !px-0 w-11 min-h-[44px] text-xl" onClick={() => bump(cls, who, 1, max)}>+</button>
        </span>
      </div>
    );
  };
  const totEn = enrol.reduce((n, c) => n + c.total, 0), totAbs = enrol.reduce((n, c) => n + (absent[c.cls]?.b ?? 0) + (absent[c.cls]?.g ?? 0), 0);
  return (
    <div className="card">
      {header}
      <div className="grid grid-cols-4 text-center rounded-xl bg-page py-2">
        {chip(t('stEnrolled'), totEn, '')}{chip(t('present'), totEn - totAbs, 'text-brand')}{chip(t('absent'), totAbs, 'text-warn')}{chip(t('stPct'), pct(totEn - totAbs, totEn) + '%', '')}
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-[#4b5b53]">{cur ? t('stFromHead') : t('stFromCensus')}</span>
        <button className="btn-ghost !min-h-[40px] text-sm" onClick={startEdit}>{t('stEdit')}</button>
      </div>
      <div className="text-xs text-[#4b5b53]">{t('stHint')}</div>
      {enrol.map((c) => (
        <div key={c.cls} className="border-t border-line pt-2 flex flex-col gap-1">
          <div className="font-semibold">{t('stClass')} {c.cls}</div>
          {c.boys > 0 && step(c.cls, 'b', c.boys, t('stAbsB'))}
          {c.girls > 0 && step(c.cls, 'g', c.girls, t('stAbsG'))}
        </div>
      ))}
      {ok && <div role="status" className="text-brand font-semibold text-sm">{t('stSaved')}</div>}
      <button className="btn" onClick={() => void save()}>{t('stSave')}</button>
    </div>
  );
}
