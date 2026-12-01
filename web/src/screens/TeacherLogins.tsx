import { useState } from 'react';
import { call, sessionOf } from '../api';
import { db } from '../db';
import { useLiveQuery } from '../live';
import { queueRecord } from '../sync';
import { useT } from '../i18n';
import { Conn } from '../conn';
import { CLASS_NAMES } from '../exams';

interface Teacher { tid: string; name: string; classes: string[]; active: boolean }

/** The head makes a login for each teacher. The PIN is shown once and only a hash is kept on the server. */
export function TeacherLogins({ conn }: { conn: Conn }) {
  const { t } = useT();
  const emis = sessionOf(conn.token)?.emis ?? '';
  const rows = useLiveQuery(() => db.records.toArray(), []);
  const list = rows.filter((r) => r.table === 'Teachers' && !r.deleted && r.key.startsWith(emis + '|')).map((r) => r.data as Teacher).sort((a, b) => a.tid.localeCompare(b.tid));
  const [name, setName] = useState(''), [classes, setClasses] = useState<string[]>([]), [editing, setEditing] = useState(''), [err, setErr] = useState('');
  const [shown, setShown] = useState<{ tid: string; pin: string; name: string } | null>(null);
  const toggle = (c: string) => setClasses((x) => (x.includes(c) ? x.filter((y) => y !== c) : [...x, c]));
  const chip = (on: boolean, text: string, f: () => void) => (
    <button key={text} type="button" aria-pressed={on} className={`rounded-full px-3 min-h-[36px] text-sm border ${on ? 'bg-brand text-white border-brand' : 'bg-white border-line'}`} onClick={f}>{text}</button>
  );

  async function make() {
    setErr('');
    if (!name.trim() || !classes.length) return setErr(t('tlNeed'));
    if (!conn.online) return setErr(t('tlOnline'));
    try {
      const r = await call<{ tid: string; pin: string }>(conn.url, { action: 'teacher.issue', token: conn.token, emis, classes, ...(editing ? { tid: editing } : {}) });
      await queueRecord(emis, 'Teachers', r.tid, { tid: r.tid, name: name.trim().slice(0, 60), classes, active: true } as Teacher);
      setShown({ tid: r.tid, pin: r.pin, name: name.trim() }); setName(''); setClasses([]); setEditing(''); void conn.sync();
    } catch (e) { setErr(conn.friendlyErr(e)); }
  }
  async function block(x: Teacher) {
    if (!conn.online) return setErr(t('tlOnline'));
    try {
      await call(conn.url, { action: 'teacher.revoke', token: conn.token, emis, tid: x.tid });
      await queueRecord(emis, 'Teachers', x.tid, { ...x, active: false }); void conn.sync();
    } catch (e) { setErr(conn.friendlyErr(e)); }
  }
  const wa = shown ? `https://wa.me/?text=${encodeURIComponent(`${shown.name}\nSchool code: ${emis}\nTeacher code: ${shown.tid}\nPIN: ${shown.pin}\n${location.href.split('#')[0]}`)}` : '';
  return (
    <div className="flex flex-col gap-3">
      <div className="card">
        <div className="text-sm">{t('tlHint')}</div>
        <input className="field" placeholder={t('tlName')} value={name} onChange={(e) => setName(e.target.value)} />
        <div className="text-sm font-semibold">{t('tlClasses')}</div>
        <div className="flex flex-wrap gap-2">{CLASS_NAMES.map((c) => chip(classes.includes(c), c, () => toggle(c)))}</div>
        <button className="btn" onClick={make}>{editing ? t('tlSave') : t('tlMake')}</button>
        {err && <div role="alert" className="text-warn text-sm">{err}</div>}
      </div>
      {shown && (
        <div role="status" className="card !border-brand">
          <div className="text-sm">{t('tlShown')}</div>
          <div className="text-lg font-bold" dir="ltr">{emis} · {shown.tid} · <span className="tracking-widest text-2xl">{shown.pin}</span></div>
          <a className="btn-ghost text-center leading-[46px]" href={wa} target="_blank" rel="noreferrer">{t('tlSend')}</a>
        </div>
      )}
      <div className="card !gap-0">
        {list.length === 0 && <div className="text-sm">{t('tlNone')}</div>}
        {list.map((x) => (
          <div key={x.tid} className="border-t first:border-t-0 border-line py-2 flex items-center gap-2">
            <div className="flex-1 min-w-0"><div className="truncate font-semibold">{x.tid} · {x.name}</div><div className="text-xs text-[#4b5b53]">{x.classes.join(', ')}</div></div>
            {x.active ? (<>
              <button className="btn-ghost !min-h-[36px] text-sm" onClick={() => { setEditing(x.tid); setName(x.name); setClasses(x.classes); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>{t('tlPin')}</button>
              <button className="btn-ghost !min-h-[36px] text-sm" onClick={() => block(x)}>{t('tlBlock')}</button>
            </>) : <span className="text-xs text-warn">{t('tlBlocked')}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}
