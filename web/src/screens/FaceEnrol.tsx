import { useEffect, useRef, useState } from 'react';
import { db } from '../db';
import { useLiveQuery } from '../live';
import { queueRecord } from '../sync';
import { Key, useT } from '../i18n';
import { Conn } from '../conn';
import { canLive, Facing, saveFacing, savedFacing, startCamera, stopCamera, toCanvas } from '../face/camera';
import { detect, enrolProblem, loadEngine, Template } from '../face/engine';

const HINTS: Key[] = ['shot1', 'shot2', 'shot3'];
const SHOTS = HINTS.length;

/** AEO only. Registers each teacher's face once: three pictures from slightly different angles. Only numbers are stored, never the pictures. */
export function FaceEnrol({ conn }: { conn: Conn }) {
  const { t } = useT();
  const rows = useLiveQuery(() => db.records.toArray(), []);
  const schools = rows.filter((r) => r.table === 'Schools' && !r.deleted).map((r) => ({ emis: r.key.split('|')[0], name: (r.data as { basic: { name: string } }).basic.name }));
  const [emis, setEmis] = useState('');
  useEffect(() => { if (!emis && schools[0]) setEmis(schools[0].emis); }, [schools.length]); // eslint-disable-line
  const staff = rows.filter((r) => r.table === 'Staff' && r.key.startsWith(emis + '|') && !r.deleted).map((r) => ({ id: r.key.slice(9), ...(r.data as { name: string; designation?: string }) }));
  const enrolled = new Set(rows.filter((r) => r.table === 'FaceTemplates' && r.key.startsWith(emis + '|') && !r.deleted).map((r) => (r.data as Template).staffId));
  const [who, setWho] = useState<{ id: string; name: string } | null>(null);
  if (schools.length === 0) return <div className="card">{t('noSchools')}</div>;
  return (
    <div className="flex flex-col gap-3">
      <div className="card">
        {schools.length > 1 && <select aria-label={t('schools')} className="field" value={emis} onChange={(e) => { setEmis(e.target.value); setWho(null); }}>{schools.map((s) => <option key={s.emis} value={s.emis}>{s.name}</option>)}</select>}
        <div className="text-sm text-[#4b5b53]">{t('enrolHint')}</div>
        <div className="font-semibold">{enrolled.size} / {staff.length} {t('enrolled')}</div>
        {staff.map((s) => (
          <div key={s.id} className="border-t border-line pt-2 flex items-center justify-between gap-2">
            <div className="text-sm"><div>{s.name}</div><div className={enrolled.has(s.id) ? 'text-brand' : 'text-[#4b5b53]'}>{enrolled.has(s.id) ? '✓ ' + t('enrolled') : t('notEnrolled')}</div></div>
            <button className={enrolled.has(s.id) ? 'btn-ghost !min-h-[40px] !px-3' : 'btn !min-h-[40px] !px-3'} onClick={() => setWho({ id: s.id, name: s.name })}>{enrolled.has(s.id) ? t('enrolAgain') : t('enrol')}</button>
          </div>
        ))}
      </div>
      {who && <EnrolPanel key={who.id} conn={conn} emis={emis} who={who} onClose={() => setWho(null)} />}
    </div>
  );
}

function EnrolPanel({ conn, emis, who, onClose }: { conn: Conn; emis: string; who: { id: string; name: string }; onClose: () => void }) {
  const { t } = useT();
  const live = canLive();
  const [facing, setFacing] = useState<Facing>(savedFacing());
  const flip = () => { const f: Facing = facing === 'user' ? 'environment' : 'user'; saveFacing(f); setFacing(f); };
  const video = useRef<HTMLVideoElement>(null), file = useRef<HTMLInputElement>(null);
  const [shots, setShots] = useState<number[][]>([]), [msg, setMsg] = useState<Key | null>(null), [busy, setBusy] = useState(true), [fail, setFail] = useState(false);
  useEffect(() => {
    let stream: MediaStream | null = null, stop = false;
    (async () => {
      try { await loadEngine(); if (live && video.current) { const s = await startCamera(video.current, facing); if (stop) return stopCamera(s); stream = s; } setBusy(false); }
      catch { setFail(true); setBusy(false); }
    })();
    return () => { stop = true; stopCamera(stream); };
  }, [live, facing]);

  async function take(src: File | HTMLVideoElement) {
    setBusy(true); setMsg(null);
    try {
      const faces = await detect(await toCanvas(src));
      const problem = enrolProblem(faces);
      if (problem) return setMsg(problem);
      const next = [...shots, faces[0].descriptor.map((x) => +x.toFixed(4))];
      setShots(next);
      if (next.length === SHOTS) {
        await queueRecord(emis, 'FaceTemplates', who.id, { staffId: who.id, name: who.name, v: 1, vecs: next, at: new Date().toISOString() });
        conn.flash(`${t('faceSaved')} · ${who.name}`); void conn.sync(); onClose();
      }
    } catch { setMsg('photoFailed'); } finally { setBusy(false); }
  }
  return (
    <div className="card">
      <b>{who.name}</b>
      {live ? <video ref={video} className="w-full aspect-[4/3] object-cover rounded-xl bg-black" style={{ transform: facing === 'user' ? 'scaleX(-1)' : 'none' }} muted playsInline />
        : <div className="text-sm">{t('snapshotNote')}</div>}
      {live && <button type="button" className="btn-ghost" onClick={flip}>🔄 {t('flipCam')}</button>}
      {!live && <input ref={file} type="file" accept="image/*" capture="user" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void take(f); }} />}
      <div className="text-sm font-semibold">{t('photo')} {Math.min(shots.length + 1, SHOTS)} / {SHOTS} · {t(HINTS[Math.min(shots.length, SHOTS - 1)])}</div>
      {msg && <div role="alert" className="text-warn text-sm font-semibold">{t(msg)}</div>}
      {fail && <div role="alert" className="text-warn text-sm font-semibold">{t('modelFail')}</div>}
      <button className="btn disabled:opacity-60" disabled={busy || fail} onClick={() => (live ? video.current && void take(video.current) : file.current?.click())}>{busy ? '⏳ ' : '📷 '}{t('capture')}</button>
      <button className="btn-ghost" onClick={onClose}>{t('cancel')}</button>
    </div>
  );
}
