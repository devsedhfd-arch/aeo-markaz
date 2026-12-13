import { useEffect, useState } from 'react';
import { call } from './api';
import { Conn } from './conn';

export interface Usage { used: number; cap: number; warn: number; urgent: number; level: 'ok' | 'warn' | 'urgent' }

/** The owner's Drive use against the 5 GB budget. Checked when the screen opens, never while offline. */
export function useUsage(conn: Conn, enabled: boolean, refresh = 0): Usage | null {
  const [u, setU] = useState<Usage | null>(null);
  useEffect(() => {
    if (!enabled || !conn.online) return;
    call<Usage>(conn.url, { action: 'photo.usage', token: conn.token }, 20000).then(setU).catch(() => undefined);
  }, [enabled, conn.online, conn.url, conn.token, refresh]);
  return u;
}
export const gb = (n: number) => (n / 1024 ** 3).toFixed(2);
