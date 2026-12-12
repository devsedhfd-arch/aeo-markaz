import { store } from './store';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getMeta, setMeta, db } from './db';
import { syncNow } from './sync';
import { useLiveQuery } from './live';
import { friendly } from './messages';
import { DEFAULT_URL, sessionOf, setupLinkUrl } from './api';
import { useT } from './i18n';

export const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** How often an idle app checks for news. Two minutes; a test can shorten it with localStorage idlePollMs. */
const IDLE_MS = Number(store.getItem('idlePollMs')) || 120_000;

/**
 * One place that owns connection state. It sends and receives by itself: right after a save, when the phone comes
 * back online, when the app is opened again, every few seconds while something is waiting (backing off after
 * failures) and every two minutes otherwise, so a second device sees changes without anyone pressing a button.
 */
export function useConn() {
  const { lang, t } = useT();
  const [url, setUrl] = useState(DEFAULT_URL), [token, setToken] = useState(''), [online, setOnline] = useState(navigator.onLine);
  const [syncing, setSyncing] = useState(false), [lastOk, setLastOk] = useState<number | null>(null), [error, setError] = useState('');
  const [msg, setMsg] = useState(''), [toast, setToast] = useState('');
  const pending = useLiveQuery(() => db.outbox.count(), 0);
  const inflight = useRef(false), fails = useRef(0), pendingRef = useRef(0), toastTimer = useRef<ReturnType<typeof setTimeout>>();
  pendingRef.current = pending;

  const flash = useCallback((text: string) => {
    setToast(text); clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(''), 5000);
  }, []);

  useEffect(() => {
    (async () => {
      let u = (await getMeta('url', '')) || DEFAULT_URL; const tk = await getMeta('token', '');
      // A setup link (?s=<script URL>) points this phone at another AEO's backend. Only while signed out, so no data mixes.
      const link = setupLinkUrl(location.search);
      if (link) {
        if (!tk) { u = link; await setMeta('url', u); } else if (link !== u) setTimeout(() => flash(t('setupLinkSignOut')), 800);
        history.replaceState(null, '', location.pathname + location.hash);
      }
      setUrl(u); setToken(tk);
    })();
    const on = () => setOnline(true), off = () => setOnline(false);
    addEventListener('online', on); addEventListener('offline', off);
    return () => { removeEventListener('online', on); removeEventListener('offline', off); };
  }, []);

  const sync = useCallback(async (manual = false) => {
    if (!url || !token) { if (manual) setError(t('signInFirst')); return; }
    if (inflight.current) return;
    inflight.current = true; setSyncing(true);
    const r = await syncNow({ url, token });
    inflight.current = false; setSyncing(false);
    if (r.error) { setError(r.error); fails.current++; }
    else {
      setError(''); fails.current = 0; setLastOk(Date.now());
      setMsg(`↑${r.pushed} ↓${r.pulled}`);
      if (r.pushed > 0 || r.photos > 0) flash(t('sent'));
    }
    return r;
  }, [url, token, t, flash]);
  const syncRef = useRef(sync); syncRef.current = sync;

  useEffect(() => {
    if (!url || !token) return;
    let stop = false; let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (stop) return;
      if (navigator.onLine && document.visibilityState === 'visible') await syncRef.current();
      const wait = fails.current > 0 ? Math.min(120_000, 15_000 * 2 ** (fails.current - 1)) : pendingRef.current > 0 ? 5_000 : IDLE_MS;
      timer = setTimeout(tick, wait);
    };
    void tick();
    const onVis = () => { if (document.visibilityState === 'visible') void syncRef.current(); };
    const onOnline = () => setTimeout(() => void syncRef.current(), 1500);
    document.addEventListener('visibilitychange', onVis); addEventListener('online', onOnline);
    return () => { stop = true; clearTimeout(timer); document.removeEventListener('visibilitychange', onVis); removeEventListener('online', onOnline); };
  }, [url, token]);

  // One phone, one person at a time: when someone else signs in, the previous person's school data is removed from this phone.
  const who = (tk: string) => { const x = tk ? sessionOf(tk) : null; return x ? `${x.role}:${x.emis ?? ''}` : ''; };
  const wipe = async () => { await db.records.clear(); await db.outbox.clear(); await setMeta('cursors', {}); };
  const saveAuth = async (u: string, tk: string) => {
    const next = who(tk), owner = await getMeta<string>('owner', '');
    if (next && owner && next !== owner) await wipe();
    if (!tk && (await db.outbox.count()) === 0) { await wipe(); await setMeta('owner', ''); } else if (next) await setMeta('owner', next);
    await setMeta('url', u); await setMeta('token', tk); setUrl(u); setToken(tk);
  };
  return { url, token, online, pending, syncing, lastOk, error, msg, setMsg, sync, flash, toast, saveAuth, friendlyErr: (e: unknown) => friendly(e, lang) };
}
export type Conn = ReturnType<typeof useConn>;
