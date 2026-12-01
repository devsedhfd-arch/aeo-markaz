import { useEffect, useMemo, useState } from 'react';
import { queueRecord } from '../sync';
import { sessionOf } from '../api';
import { useT } from '../i18n';
import { Conn, localDay } from '../conn';
import { CLASS_NAMES, MarksRec, StudentResult, TestRec, buildResults, drawCard, newId, resultText, shareCard, useClassData, waLink, waNumber } from '../exams';

type View = { k: 'list' } | { k: 'marks'; id: string } | { k: 'cards'; exam: string };

/** Tests, marks and result cards for one class. A teacher sees only the classes the head gave them. */
export function Tests({ conn }: { conn: Conn }) {
  const { t } = useT();
  const sess = sessionOf(conn.token);
  const emis = sess?.emis ?? '', mine = sess?.role === 'teacher' ? sess.cls ?? [] : CLASS_NAMES;
  const [cls, setCls] = useState(mine.includes('V') ? 'V' : mine[0] ?? '');
  const [view, setView] = useState<View>({ k: 'list' });
  const data = useClassData(emis, cls);
  useEffect(() => { setView({ k: 'list' }); }, [cls]);

  const header = (
    <label className="text-sm font-semibold">{t('cls')}
      <select aria-label={t('cls')} className="field mt-1 w-full" value={cls} onChange={(e) => setCls(e.target.value)}>{mine.map((c) => <option key={c}>{c}</option>)}</select>
    </label>
  );
  if (!cls) return <div className="card">{t('stEmpty')}</div>;
  if (data.students.length === 0) return <div className="flex flex-col gap-3"><div className="card">{header}<div className="text-sm">{t('stEmpty')}</div></div></div>;
  return (
    <div className="flex flex-col gap-3">
      {view.k === 'list' && <>
        <div className="card">{header}<div className="text-sm text-[#4b5b53]">{data.students.length} {t('stCount')}</div></div>
        <TestList conn={conn} emis={emis} cls={cls} data={data} go={setView} />
      </>}
      {view.k === 'marks' && <MarksEntry conn={conn} emis={emis} cls={cls} data={data} id={view.id} back={() => setView({ k: 'list' })} />}
      {view.k === 'cards' && <Cards data={data} cls={cls} exam={view.exam} conn={conn} back={() => setView({ k: 'list' })} />}
    </div>
  );
}

type Data = ReturnType<typeof useClassData>;

function TestList({ conn, emis, cls, data, go }: { conn: Conn; emis: string; cls: string; data: Data; go: (v: View) => void }) {
  const { t } = useT();
  const sess = sessionOf(conn.token);
  const [exam, setExam] = useState(''), [subject, setSubject] = useState(''), [total, setTotal] = useState(''), [date, setDate] = useState(localDay()), [err, setErr] = useState('');
  const exams = useMemo(() => Array.from(new Set(data.tests.map((x) => x.t.exam))), [data.tests]);
  async function create() {
    const n = Number(total);
    if (!exam.trim() || !subject.trim() || !(n > 0)) return setErr(t('exNeed'));
    setErr('');
    const id = newId();
    await queueRecord(emis, 'Tests', `${cls}|${id}`, { exam: exam.trim().slice(0, 40), subject: subject.trim().slice(0, 40), total: Math.min(1000, n), date, by: sess?.tid } as TestRec);
    setSubject(''); setTotal(''); void conn.sync();
    go({ k: 'marks', id });
  }
  return (
    <>
      <div className="card">
        <b>{t('exNew')}</b>
        <input className="field" list="exam-names" placeholder={t('exName')} value={exam} onChange={(e) => setExam(e.target.value)} />
        <datalist id="exam-names">{exams.map((e) => <option key={e} value={e} />)}</datalist>
        <input className="field" placeholder={t('subject')} value={subject} onChange={(e) => setSubject(e.target.value)} />
        <div className="flex gap-2">
          <input className="field min-w-0 flex-1" inputMode="decimal" placeholder={t('totalMarks')} value={total} onChange={(e) => setTotal(e.target.value.replace(/[^\d.]/g, ''))} />
          <input className="field min-w-0 flex-1" type="date" aria-label={t('date')} value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <button className="btn" onClick={create}>{t('exCreate')}</button>
        {err && <div role="alert" className="text-warn text-sm">{err}</div>}
      </div>
      {data.tests.length === 0 && <div className="card text-sm">{t('exNoTests')}</div>}
      {exams.map((e) => (
        <div key={e} className="card">
          <div className="flex items-center justify-between gap-2"><b className="truncate">{e}</b>
            <button className="btn-ghost !min-h-[40px] text-sm shrink-0" onClick={() => go({ k: 'cards', exam: e })}>{t('exCards')}</button></div>
          {data.tests.filter((x) => x.t.exam === e).map((x) => {
            const n = Object.keys(data.marks[x.id]?.rows ?? {}).length;
            return (
              <div key={x.id} className="border-t border-line pt-2 flex items-center justify-between gap-2">
                <div className="min-w-0"><div className="truncate font-semibold">{x.t.subject} · {x.t.total}</div>
                  <div className="text-xs text-[#4b5b53]">{x.t.date} · {n} / {data.students.length} {t('exEntered')}</div></div>
                <button className="btn-ghost !min-h-[40px] text-sm shrink-0" onClick={() => go({ k: 'marks', id: x.id })}>{t('exEnter')}</button>
              </div>
            );
          })}
        </div>
      ))}
    </>
  );
}

function MarksEntry({ conn, emis, cls, data, id, back }: { conn: Conn; emis: string; cls: string; data: Data; id: string; back: () => void }) {
  const { t } = useT();
  const test = data.tests.find((x) => x.id === id)?.t;
  const saved = data.marks[id]?.rows;
  const [vals, setVals] = useState<Record<string, string>>({}), [abs, setAbs] = useState<Record<string, boolean>>({}), [err, setErr] = useState('');
  useEffect(() => {
    const v: Record<string, string> = {}, a: Record<string, boolean> = {};
    for (const [sid, m] of Object.entries(saved ?? {})) { if (m === null) a[sid] = true; else v[sid] = String(m); }
    setVals(v); setAbs(a);
  }, [id, !!saved]); // eslint-disable-line
  if (!test) return null;
  async function save() {
    const rows: MarksRec['rows'] = {};
    for (const s of data.students) {
      if (abs[s.id]) { rows[s.id] = null; continue; }
      const raw = (vals[s.id] ?? '').trim();
      if (raw === '') continue;
      const n = Number(raw);
      if (!(n >= 0) || n > test!.total) return setErr(`${t('exOver')} (${s.name})`);
      rows[s.id] = n;
    }
    setErr('');
    await queueRecord(emis, 'Marks', `${cls}|${id}`, { rows } as MarksRec);
    conn.flash(conn.online ? t('savedSending') : t('savedOffline')); void conn.sync(); back();
  }
  return (
    <>
      <div className="card"><button className="btn-ghost !min-h-[40px] text-sm self-start" onClick={back}>{t('exBack')}</button>
        <b>{test.exam}</b><div className="text-sm">{test.subject} · {t('totalMarks')}: {test.total} · {test.date}</div></div>
      <div className="card !gap-0">
        {data.students.map((s, i) => (
          <div key={s.id} className="flex items-center gap-2 border-t first:border-t-0 border-line py-2">
            <span className="w-7 text-sm text-[#4b5b53]">{i + 1}</span>
            <span className="flex-1 min-w-0 truncate">{s.name}</span>
            <input aria-label={s.name} className="field !min-h-[42px] w-20 text-center disabled:opacity-40" inputMode="decimal" disabled={!!abs[s.id]}
              value={vals[s.id] ?? ''} onChange={(e) => setVals((v) => ({ ...v, [s.id]: e.target.value.replace(/[^\d.]/g, '') }))} />
            <button aria-pressed={!!abs[s.id]} className={`rounded-xl border min-h-[42px] px-2 text-sm ${abs[s.id] ? 'bg-warn text-white border-warn' : 'bg-white border-line'}`}
              onClick={() => setAbs((a) => ({ ...a, [s.id]: !a[s.id] }))}>{t('absent')}</button>
          </div>
        ))}
      </div>
      {err && <div role="alert" className="text-warn text-sm font-semibold">{err}</div>}
      <button className="btn" onClick={save}>{t('exSaveMarks')}</button>
    </>
  );
}

function Cards({ data, cls, exam, conn, back }: { data: Data; cls: string; exam: string; conn: Conn; back: () => void }) {
  const { t } = useT();
  const tests = data.tests.filter((x) => x.t.exam === exam);
  const results = useMemo(() => buildResults(data.students, tests, data.marks), [data, exam]); // eslint-disable-line
  const date = tests.map((x) => x.t.date).sort().pop() ?? '';
  const [prev, setPrev] = useState<{ url: string; name: string } | null>(null);
  const info = { school: data.school, cls, exam, date };
  const view = async (r: StudentResult) => setPrev({ url: URL.createObjectURL(await drawCard(r, info)), name: r.name });
  async function share(r: StudentResult) {
    const res = await shareCard(await drawCard(r, info), `${r.name}-${exam}`.replace(/[^\p{L}\p{N}-]+/gu, '_'), `${r.name} · ${exam}`);
    conn.flash(res === 'shared' ? t('exShared') : res === 'downloaded' ? t('exDownloaded') : '');
  }
  function whatsapp(r: StudentResult) {
    window.open(waLink(r.phone, resultText(r, info)), '_blank', 'noopener');
    if (!waNumber(r.phone)) conn.flash(t('exNoPhone'));
  }
  const any = results.some((r) => r.max > 0);
  return (
    <>
      <div className="card"><button className="btn-ghost !min-h-[40px] text-sm self-start" onClick={back}>{t('exBack')}</button>
        <b>{exam}</b><div className="text-sm text-[#4b5b53]">{tests.length} {t('exSubjects')}: {tests.map((x) => x.t.subject).join('، ')}</div>
        <div className="text-xs text-[#4b5b53]">{t('exWaHint')}</div><div className="text-xs text-warn">{t('exPrivacy')}</div></div>
      {!any && <div className="card text-sm">{t('exNoMarks')}</div>}
      <div className="card !gap-0">
        {results.map((r) => (
          <div key={r.sid} className="flex items-center gap-2 border-t first:border-t-0 border-line py-2">
            <span className="w-7 text-sm text-[#4b5b53]">{r.roll}</span>
            <div className="flex-1 min-w-0"><div className="truncate">{r.name}</div>
              <div className="text-xs text-[#4b5b53]">{r.max > 0 ? `${r.got}/${r.max} · ${r.pct}% · ${t('exGrade')} ${r.grade} · ${t('exRank')} ${r.rank}` : '—'}</div></div>
            <button className="btn-ghost !min-h-[38px] !px-2 text-sm" disabled={r.max === 0} onClick={() => view(r)}>{t('exPreview')}</button>
            <button className="btn-ghost !min-h-[38px] !px-2 text-sm disabled:opacity-40" disabled={r.max === 0} onClick={() => share(r)}>{t('exCardBtn')}</button>
            <button className="btn !min-h-[38px] !px-2 text-sm disabled:opacity-40" disabled={r.max === 0} onClick={() => whatsapp(r)}>{t('exWhatsapp')}</button>
          </div>
        ))}
      </div>
      {prev && (
        <div role="dialog" aria-label={prev.name} className="fixed inset-0 z-50 bg-black/70 flex flex-col items-center justify-center p-3 gap-3" onClick={() => { URL.revokeObjectURL(prev.url); setPrev(null); }}>
          <img src={prev.url} alt={prev.name} className="max-h-[85vh] max-w-full rounded-xl bg-white" />
          <button className="btn">OK</button>
        </div>
      )}
    </>
  );
}
