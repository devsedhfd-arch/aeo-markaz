import { store } from '../store';
import { useEffect, useRef, useState } from 'react';
import { call, deviceId, sessionOf, shortId } from '../api';
import { db, getMeta, setMeta } from '../db';
import { useLiveQuery } from '../live';
import { Key, useT } from '../i18n';
import { Conn, localDay } from '../conn';
import { canLive, canvasToBlob, Facing, saveFacing, savedFacing, startCamera, stopCamera, toCanvas } from '../face/camera';
import { detect, FrameResult, identify, liveConfirmed, loadEngine, Template } from '../face/engine';
import { hhmm, MAX_PHOTO_AGE_MS, position, Pos, saveCheckIn } from '../checkin';
import type { Page } from './Home';

interface Hit { name: string; late: boolean; time: string; again?: boolean }

/** The teacher stands in front of the camera. The app finds whose face it is and marks them here. */
export function FaceScan({ conn, go }: { conn: Conn; go: (p: Page) => void }) {
  const { t } = useT();
  const emis = sessionOf(conn.token)?.emis ?? '';
  const id = deviceId();
  const day = localDay();
  const rows = useLiveQuery(() => db.records.toArray(), []);
  const staff = rows.filter((r) => r.table === 'Staff' && r.key.startsWith(emis + '|') && !r.deleted).map((r) => ({ id: r.key.slice(9), ...(r.data as { name: string }) }));
  const templates: Template[] = rows.filter((r) => r.table === 'FaceTemplates' && r.key.startsWith(emis + '|') && !r.deleted).map((r) => r.data as Template);
  const done: Record<string, { at: string; late: boolean }> = {};
  rows.filter((r) => r.table === 'CheckIns' && !r.deleted && r.key.startsWith(`${emis}|${day}|`)).forEach((r) => { const d = r.data as { staffId: string; at: string; late: boolean }; done[d.staffId] = d; });

  const [approved, setApproved] = useState<boolean | null>(null);
  const [engine, setEngine] = useState<'loading' | 'ready' | 'error'>('loading');
  const [msg, setMsg] = useState<{ k: Key; warn?: boolean } | null>(null), [prog, setProg] = useState({ recognised: false, moved: false });
  const [hit, setHit] = useState<Hit | null>(null), [busy, setBusy] = useState(false), [debug, setDebug] = useState('');
  const live = canLive();
  const [facing, setFacing] = useState<Facing>(savedFacing());
  const flip = () => { const f: Facing = facing === 'user' ? 'environment' : 'user'; saveFacing(f); setFacing(f); };
  const video = useRef<HTMLVideoElement>(null), file = useRef<HTMLInputElement>(null), lastPos = useRef<Pos>(null);
  // The loop reads the latest data through refs so it never restarts when records change.
  const tRef = useRef(templates), sRef = useRef(staff), dRef = useRef(done);
  tRef.current = templates; sRef.current = staff; dRef.current = done;
  const lateAfter = store.getItem('lateAfter') || '08:00';
  const ready = approved === true && templates.length > 0;

  useEffect(() => { void getMeta<string>('devStatus:' + id, 'none').then((v) => setApproved(v === 'approved')); }, [id]);
  // If the AEO approved this phone after the last visit, find out now instead of sending the head to another screen.
  useEffect(() => {
    if (approved !== false || !conn.online) return;
    call<{ status: string }>(conn.url, { action: 'device.status', token: conn.token, deviceId: id }, 20000)
      .then((r) => { void setMeta('devStatus:' + id, r.status); if (r.status === 'approved') setApproved(true); }).catch(() => undefined);
  }, [approved, conn.online]); // eslint-disable-line
  useEffect(() => {
    if (!ready) return;
    let on = true;
    loadEngine().then(() => on && setEngine('ready')).catch(() => on && setEngine('error'));
    if (window.isSecureContext) void position().then((p) => { lastPos.current = p; });
    return () => { on = false; };
  }, [ready]);

  async function mark(staffId: string, source: HTMLCanvasElement, dist: number, method: 'face' | 'snapshot') {
    const who = sRef.current.find((s) => s.id === staffId); if (!who) return;
    const was = dRef.current[staffId];
    if (was) { setHit({ name: who.name, late: was.late, time: hhmm(new Date(was.at)), again: true }); return; }
    const r = await saveCheckIn({ emis, deviceId: id, staff: who, blob: await canvasToBlob(source), lateAfter, method, dist, pos: lastPos.current });
    navigator.vibrate?.(200);
    setHit({ name: who.name, late: r.late, time: hhmm(r.at) });
    conn.flash(`${t('checkedIn')} · ${who.name}`);
    void conn.sync();
  }

  // Live mode: look at the camera every moment, and confirm only when the same person is seen several times and moves their head.
  useEffect(() => {
    if (!live || !ready || engine !== 'ready' || !video.current) return;
    let stop = false, stream: MediaStream | null = null, timer: ReturnType<typeof setTimeout>, cool = 0, unknown = 0;
    const win: FrameResult[] = [];
    const tick = async () => {
      if (stop) return;
      try {
        if (document.visibilityState === 'visible' && video.current && video.current.readyState >= 2 && Date.now() >= cool) {
          const faces = await detect(video.current);
          if (!faces.length) { win.length = 0; unknown = 0; setProg({ recognised: false, moved: false }); setMsg({ k: 'lookTurn' }); }
          else if (faces[0].width < faces[0].frameWidth * 0.2) { setMsg({ k: 'qSmall', warn: true }); }
          else {
            const f = faces[0], who = identify(f.descriptor, tRef.current);
            const now = Date.now(); win.push({ staffId: who.staffId, yaw: f.yaw, t: now });
            while (win.length > 12 || (win[0].t ?? now) < now - 8000) win.shift(); // keep the last few seconds only
            unknown = who.staffId ? 0 : unknown + 1;
            if (store.getItem('faceDebug')) setDebug(`${who.name} ${who.dist.toFixed(2)} / ${who.second.toFixed(2)} yaw ${f.yaw.toFixed(2)}`);
            const c = liveConfirmed(win);
            setProg({ recognised: c.recognised, moved: c.moved });
            if (c.staffId && c.recognised && c.moved) {
              await mark(c.staffId, await toCanvas(video.current), who.dist, 'face');
              win.length = 0; unknown = 0; cool = Date.now() + 3500; setProg({ recognised: false, moved: false }); setMsg(null);
            } else if (unknown >= 6) setMsg({ k: 'notRecognised', warn: true });
            else setMsg({ k: 'lookTurn' });
          }
        }
      } catch { /* a bad frame is skipped */ }
      timer = setTimeout(tick, 250);
    };
    startCamera(video.current, facing).then((s) => { if (stop) return stopCamera(s); stream = s; void tick(); }).catch(() => setMsg({ k: 'cameraDenied', warn: true }));
    return () => { stop = true; clearTimeout(timer); stopCamera(stream); };
  }, [live, ready, engine, facing]); // eslint-disable-line

  // Photo mode (no secure address): take a photo with the camera app and scan that one picture.
  async function onFile(f: File | undefined) {
    if (!f) return;
    if (Date.now() - f.lastModified > MAX_PHOTO_AGE_MS) return setMsg({ k: 'freshOnly', warn: true });
    setBusy(true); setMsg(null);
    try {
      const cv = await toCanvas(f), faces = await detect(cv);
      if (!faces.length) return setMsg({ k: 'qNoFace', warn: true });
      if (faces.length > 1) return setMsg({ k: 'qMany', warn: true });
      const who = identify(faces[0].descriptor, tRef.current);
      if (!who.staffId) return setMsg({ k: 'notRecognised', warn: true });
      await mark(who.staffId, cv, who.dist, 'snapshot');
    } catch { setMsg({ k: 'photoFailed', warn: true }); } finally { setBusy(false); }
  }
  useEffect(() => { if (!hit) return; const x = setTimeout(() => setHit(null), 3500); return () => clearTimeout(x); }, [hit]);

  const total = staff.length, here = staff.filter((s) => done[s.id]).length;
  const gate = (text: Key) => (
    <div className="card"><b>{t(text)}</b><div className="text-xs text-[#4b5b53]">{t('phoneCode')}: {shortId()}</div><button className="btn" onClick={() => go('checkin')}>{t('markByPhoto')}</button></div>
  );
  if (approved === null) return null;
  if (!approved) return gate('phoneNotApproved');
  if (templates.length === 0) return gate('noTemplates');
  return (
    <div className="flex flex-col gap-3">
      <div className="card !p-3">
        <div className="relative rounded-xl overflow-hidden bg-black aspect-[4/3] flex items-center justify-center text-white text-center px-4">
          {live ? <video ref={video} className="w-full h-full object-cover" style={{ transform: facing === 'user' ? 'scaleX(-1)' : 'none' }} muted playsInline />
            : <span className="text-sm">{t('snapshotNote')}</span>}
          {live && <button type="button" aria-label={t('flipCam')} className="absolute top-2 end-2 z-10 rounded-full bg-black/60 text-white min-h-[44px] px-3 text-sm" onClick={flip}>🔄 {t('flipCam')}</button>}
          {engine === 'loading' && <div className="absolute inset-0 bg-black/70 flex items-center justify-center animate-pulse">{t('modelLoading')}</div>}
          {engine === 'error' && <div className="absolute inset-0 bg-black/80 flex items-center justify-center px-4">{t('modelFail')}</div>}
          {hit && (
            <div className={`absolute inset-0 flex flex-col items-center justify-center gap-1 ${hit.again ? 'bg-[#4b5b53]/95' : hit.late ? 'bg-warn/95' : 'bg-brand/95'}`} role="status">
              <div className="text-5xl">{hit.again ? 'ℹ️' : '✓'}</div>
              <div className="text-2xl font-bold">{hit.name}</div>
              <div>{hit.again ? t('alreadyMarked') : hit.late ? t('late') : t('here')} · {hit.time}</div>
            </div>
          )}
        </div>
        {live ? (
          <div className="flex flex-col gap-1 text-sm">
            <div className="flex gap-4"><span className={prog.recognised ? 'text-brand font-semibold' : 'text-[#4b5b53]'}>{prog.recognised ? '✓' : '○'} {t('recognised')}</span>
              <span className={prog.moved ? 'text-brand font-semibold' : 'text-[#4b5b53]'}>{prog.moved ? '✓' : '○'} {t('moved')}</span></div>
            <div className={msg?.warn ? 'text-warn font-semibold' : ''}>{t(msg?.k ?? 'lookTurn')}</div>
            {debug && <div className="text-xs font-mono" dir="ltr">{debug}</div>}
          </div>
        ) : (
          <>
            <input ref={file} type="file" accept="image/*" capture="user" hidden onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
            {msg && <div role="alert" className={msg.warn ? 'text-warn text-sm font-semibold' : 'text-sm'}>{t(msg.k)}</div>}
            <button className="btn disabled:opacity-60" disabled={busy || engine !== 'ready'} onClick={() => file.current?.click()}>{busy ? '⏳ ' : '📷 '}{t('scanBtn')}</button>
          </>
        )}
      </div>
      <div className="card !p-3">
        <div className="font-semibold">{t('today')}: {here} / {total} {t('here')}</div>
        {staff.map((s) => {
          const c = done[s.id], enrolled = templates.some((x) => x.staffId === s.id);
          return (
            <div key={s.id} className="border-t border-line pt-2 flex items-center justify-between text-sm">
              <span>{s.name}</span>
              <span className={c ? (c.late ? 'text-warn' : 'text-brand') : 'text-[#4b5b53]'}>{c ? `${c.late ? t('late') : t('here')} · ${hhmm(new Date(c.at))}` : enrolled ? t('notYet') : t('notEnrolled')}</span>
            </div>
          );
        })}
      </div>
      <button className="btn-ghost" onClick={() => go('checkin')}>{t('markByPhoto')}</button>
    </div>
  );
}
