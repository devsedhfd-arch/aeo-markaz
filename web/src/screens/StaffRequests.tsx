import { useState } from 'react';
import { db } from '../db';
import { useLiveQuery } from '../live';
import { queueDelete, queueRecord } from '../sync';
import { sessionOf } from '../api';
import { Key, useT } from '../i18n';
import { Conn } from '../conn';
import type { Page } from './Home';

type Status = 'pending' | 'approved' | 'rejected';
export interface Profile { fatherName?: string; cnic?: string; mobile?: string; address?: string; qualification?: string; joined?: string; photo?: string }
interface Req { type: 'add' | 'remove' | 'edit'; profile?: Profile; name: string; designation?: string; staffId?: string; reason: string; status: Status; at: number; decidedAt?: number }
const REMOVE_REASONS: { id: string; k: Key }[] = [{ id: 'transferred', k: 'sqTransOut' }, { id: 'retired', k: 'sqRetired' }, { id: 'resigned', k: 'sqResigned' }, { id: 'other', k: 'sqOther' }];
const ADD_REASONS: { id: string; k: Key }[] = [{ id: 'transferIn', k: 'sqTransIn' }, { id: 'newAppointment', k: 'sqNewAppt' }, { id: 'other', k: 'sqOther' }];
const reasonKey = (id: string): Key | undefined => [...REMOVE_REASONS, ...ADD_REASONS].find((r) => r.id === id)?.k;
const statusKey = (s: Status): Key => (s === 'approved' ? 'sqApproved' : s === 'rejected' ? 'sqRejected' : 'sqPending');
const statusCls = (s: Status) => (s === 'approved' ? 'text-brand' : s === 'rejected' ? 'text-warn' : 'text-[#4b5b53]');
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

const FIELDS: { k: keyof Profile; label: Key; type?: string; mode?: 'numeric' | 'tel' }[] = [
  { k: 'fatherName', label: 'pfFather' }, { k: 'cnic', label: 'pfCnic', mode: 'numeric' }, { k: 'mobile', label: 'pfMobile', mode: 'tel' },
  { k: 'address', label: 'pfAddress' }, { k: 'qualification', label: 'pfQual' }, { k: 'joined', label: 'pfJoin', type: 'date' },
];
const cnicOk = (v?: string) => /^\d{13}$/.test((v ?? '').replace(/\D/g, ''));
/** A small square JPEG (about 4 KB) so the profile photo travels with the record. */
async function shrink(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const n = 120, c = document.createElement('canvas'); c.width = n; c.height = n;
  const side = Math.min(bmp.width, bmp.height);
  c.getContext('2d')!.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, n, n);
  return c.toDataURL('image/jpeg', 0.55);
}

/** The head fills the whole teacher profile once. Used for a new teacher and for changing an existing one. */
function ProfileForm({ init, label, onSend, onClose }: { init: { name: string; designation?: string } & Profile; label: Key; onSend: (name: string, designation: string, p: Profile) => Promise<void>; onClose: () => void }) {
  const { t } = useT();
  const [name, setName] = useState(init.name), [desig, setDesig] = useState(init.designation ?? ''), [err, setErr] = useState('');
  const [p, setP] = useState<Profile>({ fatherName: init.fatherName, cnic: init.cnic, mobile: init.mobile, address: init.address, qualification: init.qualification, joined: init.joined, photo: init.photo });
  async function go() {
    if (!name.trim() || !cnicOk(p.cnic)) return setErr(t('pfNeed'));
    const clean: Profile = {};
    for (const f of FIELDS) { const v = (p[f.k] ?? '').trim(); if (v) clean[f.k] = v.slice(0, 120); }
    if (clean.cnic) clean.cnic = clean.cnic.replace(/\D/g, '');
    if (p.photo) clean.photo = p.photo;
    await onSend(name.trim().slice(0, 80), desig.trim().slice(0, 60), clean);
  }
  return (
    <div className="card">
      <input className="field w-full min-w-0" placeholder={t('sqName')} aria-label={t('sqName')} value={name} onChange={(e) => { setName(e.target.value); setErr(''); }} />
      <input className="field w-full min-w-0" placeholder={t('sqDesig')} aria-label={t('sqDesig')} value={desig} onChange={(e) => setDesig(e.target.value)} />
      {FIELDS.map((f) => (
        <label key={f.k} className="text-sm font-semibold">{t(f.label)}
          <input className="field w-full min-w-0 mt-1" type={f.type ?? 'text'} inputMode={f.mode} value={p[f.k] ?? ''} onChange={(e) => { setP({ ...p, [f.k]: e.target.value }); setErr(''); }} />
        </label>
      ))}
      <div className="flex items-center gap-3">
        {p.photo && <img src={p.photo} alt="" className="w-16 h-16 rounded-xl object-cover" />}
        <label className="btn-ghost cursor-pointer">📷 {t('pfPick')}
          <input type="file" accept="image/*" capture="user" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { try { setP({ ...p, photo: await shrink(f) }); } catch { /* ignore */ } } }} />
        </label>
      </div>
      {err && <div role="alert" className="text-warn text-sm font-semibold">{err}</div>}
      <button className="btn" onClick={() => void go()}>{t(label)}</button>
      <button className="btn-ghost" onClick={onClose}>{t('sqCancel')}</button>
    </div>
  );
}

/** The head's teacher list. A new teacher or any change to a profile goes to the CMO first; nothing changes until the CMO approves. */
export function StaffManage({ conn }: { conn: Conn }) {
  const { t } = useT();
  const emis = sessionOf(conn.token)?.emis ?? '';
  const rows = useLiveQuery(() => db.records.toArray(), []);
  const staff = rows.filter((r) => r.table === 'Staff' && r.key.startsWith(emis + '|') && !r.deleted).map((r) => ({ id: r.key.slice(emis.length + 1), ...(r.data as { name: string; designation?: string } & Profile) }));
  const reqs = rows.filter((r) => r.table === 'StaffRequests' && r.key.startsWith(emis + '|') && !r.deleted).map((r) => ({ key: r.key, ...(r.data as Req) })).sort((a, b) => b.at - a.at);
  const [openId, setOpenId] = useState(''), [why, setWhy] = useState(''), [form, setForm] = useState<'' | 'new' | string>('');
  const pendingFor = (id: string) => reqs.some((r) => (r.type === 'remove' || r.type === 'edit') && r.staffId === id && r.status === 'pending');

  async function send(data: Omit<Req, 'status' | 'at'>) {
    await queueRecord(emis, 'StaffRequests', newId(), { ...data, status: 'pending', at: Date.now() } as Req);
    conn.flash(t('sqSent')); void conn.sync();
  }
  async function remove(s: { id: string; name: string; designation?: string }) {
    if (!why) return;
    await send({ type: 'remove', staffId: s.id, name: s.name, designation: s.designation, reason: why });
    setOpenId(''); setWhy('');
  }
  const chip = (on: boolean, text: string, f: () => void, k: string) => (
    <button key={k} aria-pressed={on} className={`rounded-full px-3 min-h-[36px] text-sm border ${on ? 'bg-brand text-white border-brand' : 'bg-white border-line'}`} onClick={f}>{text}</button>
  );
  const editing = staff.find((s) => s.id === form);
  return (
    <div className="flex flex-col gap-3">
      {form === 'new' && <ProfileForm init={{ name: '' }} label="sqSend" onClose={() => setForm('')} onSend={async (name, designation, profile) => { await send({ type: 'add', name, designation, reason: 'newAppointment', profile }); setForm(''); }} />}
      {editing && <ProfileForm key={editing.id} init={editing} label="sqSendEdit" onClose={() => setForm('')} onSend={async (name, designation, profile) => { await send({ type: 'edit', staffId: editing.id, name, designation, reason: 'other', profile }); setForm(''); }} />}
      {!form && <button className="btn" onClick={() => setForm('new')}>➕ {t('sqAddBtn')}</button>}
      <div className="card">
        <b>{t('sqMine')}</b>
        {staff.length === 0 && <div className="text-sm">{t('sqNone')}</div>}
        {staff.map((s) => (
          <div key={s.id} className="border-t border-line pt-2 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {s.photo && <img src={s.photo} alt="" className="w-10 h-10 rounded-lg object-cover shrink-0" />}
                <div className="text-sm min-w-0"><div className="truncate">{s.name}</div>{s.designation && <div className="text-xs text-[#4b5b53] truncate">{s.designation}</div>}</div>
              </div>
              {pendingFor(s.id) ? <span className="text-xs text-[#4b5b53] shrink-0">{t('sqPending')}</span>
                : <div className="flex gap-2 shrink-0">
                  <button className="btn-ghost !min-h-[40px] text-sm" onClick={() => setForm(s.id)}>{t('sqEdit')}</button>
                  <button className="btn-ghost !min-h-[40px] text-sm" onClick={() => { setOpenId(openId === s.id ? '' : s.id); setWhy(''); }}>{t('sqRemove')}</button>
                </div>}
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
      {reqs.length > 0 && (
        <div className="card">
          <b>{t('sqMyReq')}</b>
          {reqs.map((r) => (
            <div key={r.key} className="border-t border-line pt-2 flex items-center justify-between gap-2 text-sm">
              <div className="min-w-0"><div className="truncate">{r.type === 'add' ? t('sqAdd') : r.type === 'edit' ? t('sqEditT') : t('sqRemoveT')}: {r.name}</div>{r.type !== 'edit' && reasonKey(r.reason) && <div className="text-xs text-[#4b5b53]">{t(reasonKey(r.reason)!)}</div>}</div>
              <span className={`shrink-0 font-semibold ${statusCls(r.status)}`}>{t(statusKey(r.status))}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const LABEL: Record<string, Key> = { photo: 'pfPhoto', fatherName: 'pfFather', cnic: 'pfCnic', mobile: 'pfMobile', address: 'pfAddress', qualification: 'pfQual', joined: 'pfJoin', designation: 'sqDesig', name: 'sqName' };

/** The CMO's inbox. Approving applies the change to the staff list; the request then shows as decided. */
export function StaffInbox({ conn, go }: { conn: Conn; go: (p: Page) => void }) {
  const { t } = useT();
  const rows = useLiveQuery(() => db.records.toArray(), []);
  const [msg, setMsg] = useState('');
  const nameOf = (e: string) => (rows.find((r) => r.table === 'Schools' && r.key.startsWith(e + '|'))?.data as { basic: { name: string } } | undefined)?.basic.name ?? e;
  const all = rows.filter((r) => r.table === 'StaffRequests' && !r.deleted).map((r) => { const [emis, id] = r.key.split('|'); return { key: r.key, emis, id, ...(r.data as Req) }; }).sort((a, b) => b.at - a.at);
  const pending = all.filter((r) => r.status === 'pending'), done = all.filter((r) => r.status !== 'pending').slice(0, 10);
  const current = (r: (typeof all)[number]) => (rows.find((x) => x.table === 'Staff' && x.key === `${r.emis}|${r.staffId}` && !x.deleted)?.data ?? {}) as Record<string, string>;
  /** What an edit request would change, field by field. */
  const diff = (r: (typeof all)[number]) => {
    const cur = current(r), next: Record<string, string> = { name: r.name, designation: r.designation ?? '', ...(r.profile ?? {}) };
    return Object.keys(LABEL).filter((k) => k in next && (next[k] ?? '') !== (cur[k] ?? '')).map((k) => ({ k, from: cur[k] ?? '', to: next[k] ?? '' }));
  };

  async function decide(r: (typeof all)[number], yes: boolean) {
    setMsg('');
    if (yes) {
      if (r.type === 'add') {
        await queueRecord(r.emis, 'Staff', 'N' + newId(), { name: r.name, gender: '', designation: r.designation ?? '', ...(r.profile ?? {}) });
        setMsg(t('sqApprovedHead'));
      } else if (r.type === 'edit' && r.staffId) {
        await queueRecord(r.emis, 'Staff', r.staffId, { ...current(r), name: r.name, designation: r.designation ?? '', ...(r.profile ?? {}) });
        setMsg(t('sqDone'));
      } else if (r.staffId) {
        await queueDelete(r.emis, 'Staff', r.staffId);
        await queueDelete(r.emis, 'FaceTemplates', r.staffId);
        setMsg(t('sqDone'));
      }
    }
    await queueRecord(r.emis, 'StaffRequests', r.id, { type: r.type, name: r.name, designation: r.designation, staffId: r.staffId, reason: r.reason, profile: r.profile, at: r.at, status: yes ? 'approved' : 'rejected', decidedAt: Date.now() } as Req);
    conn.flash(conn.online ? t('savedSending') : t('savedOffline')); void conn.sync();
  }
  const card = (r: (typeof all)[number], actions: boolean) => (
    <div key={r.key} className="border-t border-line pt-2 flex flex-col gap-2">
      <div className="flex items-start justify-between gap-2">
        <div className="flex gap-2 min-w-0">
          {r.profile?.photo && <img src={r.profile.photo} alt="" className="w-14 h-14 rounded-lg object-cover shrink-0" />}
          <div className="text-sm min-w-0">
            <div className="font-semibold">{r.type === 'add' ? '➕ ' + t('sqAdd') : r.type === 'edit' ? '✏️ ' + t('sqEditT') : '➖ ' + t('sqRemoveT')}: {r.name}</div>
            {r.designation && <div className="text-xs text-[#4b5b53]">{r.designation}</div>}
            <div className="text-xs text-[#4b5b53]">{nameOf(r.emis)}{r.type !== 'edit' && reasonKey(r.reason) ? ' · ' + t(reasonKey(r.reason)!) : ''}</div>
          </div>
        </div>
        {!actions && <span className={`shrink-0 text-sm font-semibold ${statusCls(r.status)}`}>{t(statusKey(r.status))}</span>}
      </div>
      {r.type === 'add' && r.profile && (
        <div className="text-xs text-[#4b5b53] flex flex-col gap-0.5">
          {FIELDS.filter((f) => r.profile![f.k]).map((f) => <div key={f.k}>{t(f.label)}: <span dir="ltr">{r.profile![f.k]}</span></div>)}
        </div>
      )}
      {r.type === 'edit' && (
        <div className="text-xs flex flex-col gap-0.5">
          <b>{t('sqChanges')}</b>
          {diff(r).length === 0 && <div>{t('sqNoChange')}</div>}
          {diff(r).map((d) => d.k === 'photo' ? <div key={d.k}>📷 {t('pfPhoto')} → <img src={d.to} alt="" className="inline w-10 h-10 rounded object-cover" /></div> : <div key={d.k}>{t(LABEL[d.k])}: <span className="line-through opacity-60" dir="ltr">{d.from || '—'}</span> → <span dir="ltr">{d.to}</span></div>)}
        </div>
      )}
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
      </div>
      {done.length > 0 && <div className="card"><b>{t('sqRecent')}</b>{done.map((r) => card(r, false))}</div>}
    </div>
  );
}
