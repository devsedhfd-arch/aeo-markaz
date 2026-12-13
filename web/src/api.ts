import { store } from './store';
export class ApiFailure extends Error {
  constructor(public code: string, message: string, public ref?: string) { super(message); }
}
/** The Apps Script web app of this markaz. It is not a secret: every call still needs a sign-in. Change it only if the backend is deployed again from scratch. */
/** The script URL from a setup link such as ?s=https%3A%2F%2Fscript.google.com%2Fmacros%2Fs%2F...%2Fexec, or null. Only Apps Script web app URLs are accepted. */
export function setupLinkUrl(search: string): string | null {
  const v = new URLSearchParams(search).get('s');
  return v && /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(v) ? v : null;
}
export const DEFAULT_URL = (import.meta.env.VITE_SCRIPT_URL as string | undefined) || 'https://script.google.com/macros/s/AKfycbwzqAqokvl4I5RwVf_f5fo9AgPvf-BWPU7Mho0QDFVxXhTCG__HZgwtG5TfFoxK1ZHtIA/exec';
export const TIMEOUT_MS = 40_000;
export const EXPECTED_SERVER_MAJOR_MINOR = '0.7';

/** text/plain avoids a CORS preflight, which Apps Script web apps cannot answer. A call never waits forever. */
export async function call<T>(url: string, body: Record<string, unknown>, timeoutMs = TIMEOUT_MS): Promise<T> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), signal: ctl.signal });
  } catch (e) {
    throw new ApiFailure((e as Error).name === 'AbortError' ? 'timeout' : 'network', 'No connection');
  } finally {
    clearTimeout(timer);
  }
  let j: any;
  try { j = await res.json(); } catch { throw new ApiFailure('badresponse', 'Unreadable reply'); }
  if (!j.ok) throw new ApiFailure(j.code ?? 'error', j.error ?? 'Server error', j.ref);
  return j.result as T;
}

/** Reads the role and school from a token for display only. The server checks the signature on every call. */
export function sessionOf(token: string): { role: 'aeo' | 'head' | 'teacher'; emis: string | null; tid?: string; cls?: string[]; guest?: boolean; ro?: boolean } | null {
  try {
    const b = token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
    const j = JSON.parse(decodeURIComponent(escape(atob(b + '='.repeat((4 - (b.length % 4)) % 4)))));
    return j && (j.role === 'aeo' || j.role === 'head' || j.role === 'teacher') ? { role: j.role, emis: j.emis ?? null, tid: j.tid, cls: j.cls, ...(j.guest ? { guest: true } : {}), ...(j.ro ? { ro: true } : {}) } : null;
  } catch { return null; }
}

/** A random id for this phone, made once and kept. The AEO approves this id. */
export function deviceId(): string {
  let id = store.getItem('deviceId') ?? '';
  if (!/^[a-f0-9]{32}$/.test(id)) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    store.setItem('deviceId', id);
  }
  return id;
}

/** Keeps a copy of the device id in IndexedDB and asks the browser not to evict site data, so a phone is not registered twice by accident. */
export async function protectDeviceId(): Promise<void> {
  try {
    const { db } = await import('./db');
    const have = store.getItem('deviceId') ?? '';
    const saved = (await db.meta.get('deviceId'))?.v as string | undefined;
    if (!/^[a-f0-9]{32}$/.test(have) && saved && /^[a-f0-9]{32}$/.test(saved)) store.setItem('deviceId', saved);
    await db.meta.put({ k: 'deviceId', v: deviceId() });
    await navigator.storage?.persist?.();
  } catch { /* best effort */ }
}
export const shortId = () => deviceId().slice(-4).toUpperCase();
