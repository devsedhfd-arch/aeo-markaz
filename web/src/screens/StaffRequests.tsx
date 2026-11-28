import { useState } from 'react';
import { db } from '../db';
import { useLiveQuery } from '../live';
import { queueDelete, queueRecord } from '../sync';
import { sessionOf } from '../api';
import { Key, useT } from '../i18n';
import { Conn } from '../conn';
import type { Page } from './Home';

type Status = 'pending' | 'approved' | 'rejected';
interface Req { type: 'add' | 'remove'; name: string; designation?: string; staffId?: string; reason: string; status: Status; at: number; decidedAt?: number }
const REMOVE_REASONS: { id: string; k: Key }[] = [{ id: 'transferred', k: 'sqTransOut' }, { id: 'retired', k: 'sqRetired' }, { id: 'resigned', k: 'sqResigned' }, { id: 'other', k: 'sqOther' }];
const ADD_REASONS: { id: string; k: Key }[] = [{ id: 'transferIn', k: 'sqTransIn' }, { id: 'newAppointment', k: 'sqNewAppt' }, { id: 'other', k: 'sqOther' }];
const reasonKey = (id: string): Key | undefined => [...REMOVE_REASONS, ...ADD_REASONS].find((r) => r.id === id)?.k;
const statusKey = (s: Status): Key => (s === 'approved' ? 'sqApproved' : s === 'rejected' ? 'sqRejected' : 'sqPending');
const statusCls = (s: Status) => (s === 'approved' ? 'text-brand' : s === 'rejected' ? 'text-warn' : 'text-[#4b5b53]');
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/** The head's teacher list: ask the AEO to remove a teacher or to add a new one. Nothing changes until the AEO approves. */
export function StaffManage({ conn }: { conn: Conn }) {
  const { t } = useT();
  const emis = sessionOf(conn.token)?.emis ?? '';
  const rows = useLiveQuery(() => db.records.toArray(), []);
  const staff = rows.filter((r) => r.table === 'Staff' && r.key.startsWith(emis + '|') && !r.deleted).map((r) => ({ id: r.key.slice(emis.length + 1), ...(r.data as { name: string; designation?: string }) }));
  const reqs = rows.filter((r) => r.table === 'StaffRequests' && r.key.startsWith(emis + '|') && !r.deleted).map((r) => ({ key: r.key, ...(r.data as Req) })).sort((a, b) => b.at - a.at);
  const [openId, setOpenId] = useState(''), [why, setWhy] = useState('');
  const [nName, setNName] = useState(''), [nDesig, setNDesig] = useState(''), [nWhy, setNWhy] = useState('newAppointment'), [err, setErr] = useState(''), [ok, setOk] = useState(false);
  const pendingFor = (id: string) => reqs.some((r) => r.type === 'remove' && r.staffId === id && r.status === 'pending');

  async function send(data: Omit<Req, 'status' | 'at'>) {
    await queueRecord(emis, 'StaffRequests', newId(), { ...data, status: 'pending', at: Date.now() } as Req);
    setOk(true); setErr('');
    conn.flash(t('sqSent')); void conn.sync();
  }
  async function remove(s: { id: string; name: string; designation?: string }) {
    if (!why) return;
    await send({ type: 'remove', staffId: s.id, name: s.name, designation: s.designation, reason: why });
    setOpenId(''); setWhy('');
  }
  async function add() {
    if (!nName.trim()) return setErr(t('sqNeedName'));
    await send({ type: 'add', name: nName.trim().slice(0, 80), designation: nDesig.trim().slice(0, 60), reason: nWhy });
    setNName(''); setNDesig('');
  }
  const chip = (on: boolean, text: string, f: () => void, k: string) => (
    <button key={k} aria-pressed={on} className={`rounded-full px-3 min-h-[36px] text-sm border ${on ? 'bg-brand text-white border-brand' : 'bg-white border-line'}`} onClick={f}>{text}</button>
  );
  return (
    <div className="flex flex-col gap-3">
      <div className="card">
        <b>{t('sqMine')}</b>
        {staff.length === 0 && <div className="text-sm">{t('sqNone')}</div>}
        {staff.map((s) => (
          <div key={s.id} className="border-t border-line pt-2 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm min-w-0"><div className="truncate">{s.name}</div>{s.designation && <div className="text-xs text-[#4b5b53] truncate">{s.designation}</div>}</div>
              {pendingFor(s.id) ? <span className="text-xs text-[#4b5b53] shrink-0">{t('sqPending')}</span>
                : <button className="btn-ghost !min-h-[40px] text-sm shrink-0" onClick={() => { setOpenId(openId === s.id ? '' : s.id); setWhy(''); }}>{t('sqRemove')}</button>}
            </div>
            {openId === s.id && (
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap gap-2" role="group" aria-label={t('sqWhy')}>{REMOVE_REASONS.map((r) => chip(why === r.id, t(r.k), () => setWhy(r.id), r.id))}</div>
                <button className="btn disabled:opacity-50" disabled={!why} onClick={() => void remove(s)}>{t('sqSend')}</button>
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="card">
        <b>{t('sqAddTitle')}</b>
        <input className="field w-full min-w-0" placeholder={t('sqName')} aria-label={t('sqName')} value={nName} onChange={(e) => { setNName(e.target.value); setErr(''); }} />
        <input className="field w-full min-w-0" placeholder={t('sqDesig')} aria-label={t('sqDesig')} value={nDesig} onChange={(e) => setNDesig(e.target.value)} />
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('sqWhy')}>{ADD_REASONS.map((r) => chip(nWhy === r.id, t(r.k), () => setNWhy(r.id), r.id))}</div>
        {err && <div role="alert" className="text-warn text-sm font-semibold">{err}</div>}
        {ok && !err && <div role="status" className="text-brand text-sm font-semibold">{t('sqSent')}</div>}
        <button className="btn" onClick={() => void add()}>{t('sqSend')}</button>
      </div>
      {reqs.length > 0 && (
        <div className="card">
          <b>{t('sqMyReq')}</b>
          {reqs.map((r) => (
            <div key={r.key} className="border-t border-line pt-2 flex items-center justify-between gap-2 text-sm">
              <div className="min-w-0"><div className="truncate">{r.type === 'add' ? t('sqAdd') : t('sqRemoveT')}: {r.name}</div>{reasonKey(r.reason) && <div className="text-xs text-[#4b5b53]">{t(reasonKey(r.reason)!)}</div>}</div>
              <span className={`shrink-0 font-semibold ${statusCls(r.status)}`}>{t(statusKey(r.status))}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** The AEO's inbox. Approving applies the change to the staff list; the request then shows as decided. */
export function StaffInbox({ conn, go }: { conn: Conn; go: (p: Page) => void }) {
  const { t } = useT();
  const rows = useLiveQuery(() => db.records.toArray(), []);
  const [msg, setMsg] = useState('');
  const nameOf = (e: string) => (rows.find((r) => r.table === 'Schools' && r.key.startsWith(e + '|'))?.data as { basic: { name: string } } | undefined)?.basic.name ?? e;
  const all = rows.filter((r) => r.table === 'StaffRequests' && !r.deleted).map((r) => { const [emis, id] = r.key.split('|'); return { key: r.key, emis, id, ...(r.data as Req) }; }).sort((a, b) => b.at - a.at);
  const pending = all.filter((r) => r.status === 'pending'), done = all.filter((r) => r.status !== 'pending').slice(0, 10);

  async function decide(r: (typeof all)[number], yes: boolean) {
    setMsg('');
    if (yes) {
      if (r.type === 'add') {
        await queueRecord(r.emis, 'Staff', 'N' + newId(), { name: r.name, gender: '', designation: r.designation ?? '' });
        setMsg(t('sqEnrolHint'));
      } else if (r.staffId) {
        await queueDelete(r.emis, 'Staff', r.staffId);
        await queueDelete(r.emis, 'FaceTemplates', r.staffId);
        setMsg(t('sqDone'));
      }
    }
    await queueRecord(r.emis, 'StaffRequests', r.id, { type: r.type, name: r.name, designation: r.designation, staffId: r.staffId, reason: r.reason, at: r.at, status: yes ? 'approved' : 'rejected', decidedAt: Date.now() } as Req);
    conn.flash(conn.online ? t('savedSending') : t('savedOffline')); void conn.sync();
  }
  const card = (r: (typeof all)[number], actions: boolean) => (
    <div key={r.key} className="border-t border-line pt-2 flex flex-col gap-2">
      <div className="flex items-start justify-between gap-2">
        <div className="text-sm min-w-0">
          <div className="font-semibold">{r.type === 'add' ? '➕ ' + t('sqAdd') : '➖ ' + t('sqRemoveT')}: {r.name}</div>
          {r.designation && <div className="text-xs text-[#4b5b53]">{r.designation}</div>}
          <div className="text-xs text-[#4b5b53]">{nameOf(r.emis)}{reasonKey(r.reason) ? ' · ' + t(reasonKey(r.reason)!) : ''}</div>
        </div>
        {!actions && <span className={`shrink-0 text-sm font-semibold ${statusCls(r.status)}`}>{t(statusKey(r.status))}</span>}
      </div>
      {actions && (
        <div className="flex gap-2">
          <button className="btn flex-1" onClick={() => void decide(r, true)}>{t('sqApprove')}</button>
          <button className="btn-ghost flex-1" onClick={() => void decide(r, false)}>{t('sqReject')}</button>
        </div>
      )}
    </div>
  );
  return (
    <div className="flex flex-col gap-3">
      <div className="card">
        {pending.length === 0 ? <div className="text-sm">{t('sqNone')}</div> : pending.map((r) => card(r, true))}
        {msg && <div role="status" className="text-brand text-sm font-semibold">{msg}</div>}
        {msg === t('sqEnrolHint') && <button className="btn-ghost" onClick={() => go('enrol')}>{t('enrolFaces')}</button>}
      </div>
      {done.length > 0 && <div className="card"><b>{t('sqRecent')}</b>{done.map((r) => card(r, false))}</div>}
    </div>
  );
}
