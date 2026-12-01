import { useEffect, useState } from 'react';
import { db } from '../db';
import { useLiveQuery } from '../live';
import { sessionOf } from '../api';
import { queueDelete, queueRecord } from '../sync';
import { Key, useT } from '../i18n';
import { Conn, localDay } from '../conn';
import { Entry, FUNDS, Fund, HEADS, rs, summarize } from '../finance';

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

function useEntries(emis: string): Entry[] {
  const rows = useLiveQuery(() => db.records.toArray(), []);
  return rows.filter((r) => !r.deleted && (r.table === 'FundReceipts' || r.table === 'Expenditures') && r.key.startsWith(emis + '|'))
    .map((r) => ({ ...(r.data as Omit<Entry, 'id' | 'at'>), id: r.key.split('|')[1], at: r.updatedAt }) as Entry)
    .filter((x) => x.fund === 'NSB' || x.fund === 'FTF');
}

function Numbers({ fund, s, month }: { fund: Fund; s: ReturnType<typeof summarize>; month: string }) {
  const { t } = useT();
  const cell = (k: Key, v: string, strong = false) => <div className="rounded-xl bg-page p-2"><div className="text-xs text-[#4b5b53]">{t(k)}</div><div className={`${strong ? 'font-bold text-brand' : 'font-semibold'} text-[15px]`} dir="ltr">{v}</div></div>;
  return (
    <div className="card" aria-label={`${fund} ${month}`}>
      <b>{fund} · {month}</b>
      <div className="text-xs text-[#4b5b53]">{t(fund === 'NSB' ? 'fNsbHint' : 'fFtfHint')}</div>
      <div className="grid grid-cols-2 gap-2">
        {cell('fPrev', rs(s.prev))}
        {cell(fund === 'NSB' ? 'fRecv' : 'fColl', rs(s.received))}
        {cell('fSpent', rs(s.spent))}
        {cell('fBal', rs(s.balance), true)}
      </div>
      {fund === 'NSB' && <div className="text-sm">{t('fTotalRecv')}: <b dir="ltr">{rs(s.totalReceived)}</b></div>}
    </div>
  );
}

/** Head: record money in and out of NSB and FTF per month. AEO: read the same figures for every school. */
export function Finance({ conn }: { conn: Conn }) {
  const { t } = useT();
  const sess = sessionOf(conn.token);
  const isAeo = sess?.role === 'aeo';
  const rows = useLiveQuery(() => db.records.toArray(), []);
  const schools = rows.filter((r) => r.table === 'Schools' && !r.deleted).map((r) => ({ emis: r.key.split('|')[0], name: (r.data as { basic: { name: string } }).basic.name }));
  const [month, setMonth] = useState(localDay().slice(0, 7));
  const [pick, setPick] = useState('');
  const emis = isAeo ? pick : sess?.emis ?? '';
  useEffect(() => { if (isAeo && !pick && schools[0]) setPick(schools[0].emis); }, [schools.length]); // eslint-disable-line
  const entries = useEntries(emis);
  const [fund, setFund] = useState<Fund>('NSB');
  const monthPick = <input type="month" aria-label={t('month')} className="field w-full min-w-0" value={month} onChange={(e) => setMonth(e.target.value)} />;

  if (isAeo) {
    return (
      <div className="flex flex-col gap-3">
        <div className="card">
          <select aria-label={t('schools')} className="field w-full min-w-0" value={pick} onChange={(e) => setPick(e.target.value)}>{schools.map((s) => <option key={s.emis} value={s.emis}>{s.name}</option>)}</select>
          {monthPick}
        </div>
        {FUNDS.map((f) => <Numbers key={f} fund={f} s={summarize(entries, f, month)} month={month} />)}
        <List entries={entries.filter((x) => x.month === month)} />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="card">
        <div className="flex gap-2">{FUNDS.map((f) => (
          <button key={f} aria-pressed={fund === f} className={`flex-1 rounded-xl border min-h-[44px] font-semibold ${fund === f ? 'bg-brand text-white border-brand' : 'bg-white border-line'}`} onClick={() => setFund(f)}>{f}</button>
        ))}</div>
        {monthPick}
      </div>
      <Numbers fund={fund} s={summarize(entries, fund, month)} month={month} />
      <AddForm conn={conn} emis={emis} fund={fund} month={month} />
      <List entries={entries.filter((x) => x.fund === fund && x.month === month)} del={async (x) => { await queueDelete(emis, x.kind === 'spend' ? 'Expenditures' : 'FundReceipts', x.id); void conn.sync(); }} />
    </div>
  );
}

function AddForm({ conn, emis, fund, month }: { conn: Conn; emis: string; fund: Fund; month: string }) {
  const { t } = useT();
  const [kind, setKind] = useState<'receipt' | 'spend' | 'opening'>('receipt');
  const [amount, setAmount] = useState(''), [date, setDate] = useState(localDay()), [note, setNote] = useState(''), [head, setHead] = useState<string>(HEADS[0]), [err, setErr] = useState('');
  async function save() {
    const n = Number(amount);
    if (!(n > 0) && !(kind === 'opening' && amount.trim() !== '' && n >= 0)) return setErr(t('fAmountErr'));
    if (kind === 'spend' && !note.trim() && head === 'other') return setErr(t('fNoteErr'));
    setErr('');
    const d = kind === 'opening' ? `${month}-01` : date;
    const data = { fund, kind, month: d.slice(0, 7), date: d, amount: Math.round(n * 100) / 100, note: note.trim().slice(0, 120) || undefined, ...(kind === 'spend' ? { head } : {}) };
    await queueRecord(emis, kind === 'spend' ? 'Expenditures' : 'FundReceipts', newId(), data);
    setAmount(''); setNote(''); conn.flash(conn.online ? t('savedSending') : t('savedOffline')); void conn.sync();
  }
  const seg = (k: typeof kind, label: string) => <button key={k} aria-pressed={kind === k} className={`flex-1 rounded-xl border min-h-[42px] text-sm px-1 ${kind === k ? 'bg-brand text-white border-brand' : 'bg-white border-line'}`} onClick={() => setKind(k)}>{label}</button>;
  return (
    <div className="card">
      <div className="flex gap-2">{seg('receipt', t(fund === 'NSB' ? 'fAddRecv' : 'fAddColl'))}{seg('spend', t('fAddSpend'))}{seg('opening', t('fSetPrev'))}</div>
      {kind === 'opening' && <div className="text-xs text-[#4b5b53]">{t('fPrevHint')} ({month})</div>}
      <input className="field" inputMode="decimal" dir="ltr" placeholder={t('fAmount')} value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} />
      {kind !== 'opening' && <input className="field w-full min-w-0" type="date" aria-label={t('date')} value={date} onChange={(e) => setDate(e.target.value)} />}
      {kind === 'spend' && <div className="flex flex-wrap gap-2">{HEADS.map((h) => (
        <button key={h} type="button" aria-pressed={head === h} className={`rounded-full px-3 min-h-[36px] text-sm border ${head === h ? 'bg-brand text-white border-brand' : 'bg-white border-line'}`} onClick={() => setHead(h)}>{t(('h_' + h) as Key)}</button>
      ))}</div>}
      <input className="field" placeholder={t('fNote')} value={note} onChange={(e) => setNote(e.target.value)} />
      <button className="btn" onClick={save}>{t('fSave')}</button>
      {err && <div role="alert" className="text-warn text-sm">{err}</div>}
    </div>
  );
}

function List({ entries, del }: { entries: Entry[]; del?: (x: Entry) => void }) {
  const { t } = useT();
  const sorted = [...entries].sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at);
  return (
    <div className="card !gap-0">
      <b className="pb-1">{t('fEntries')}</b>
      {sorted.length === 0 && <div className="text-sm">{t('fNone')}</div>}
      {sorted.map((x) => (
        <div key={x.id} className="flex items-center gap-2 border-t border-line py-2">
          <div className="flex-1 min-w-0">
            <div className="text-sm font-semibold truncate">{x.fund} · {x.kind === 'spend' ? `${t('fAddSpend')} (${t(('h_' + (x.head ?? 'other')) as Key)})` : x.kind === 'opening' ? t('fPrev') : t(x.fund === 'NSB' ? 'fRecv' : 'fColl')}</div>
            <div className="text-xs text-[#4b5b53] truncate">{x.date}{x.note ? ' · ' + x.note : ''}</div>
          </div>
          <div className={`font-bold ${x.kind === 'spend' ? 'text-warn' : 'text-brand'}`} dir="ltr">{x.kind === 'spend' ? '-' : '+'}{rs(x.amount)}</div>
          {del && <button className="btn-ghost !min-h-[34px] !px-2 text-xs" onClick={() => del(x)}>{t('del')}</button>}
        </div>
      ))}
    </div>
  );
}
