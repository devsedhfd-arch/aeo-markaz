import { useEffect, useState } from 'react';
import { liveQuery } from 'dexie';
/** Small wrapper so the page re-renders when IndexedDB changes. */
export function useLiveQuery<T>(q: () => Promise<T> | T, initial: T): T {
  const [v, setV] = useState<T>(initial);
  useEffect(() => {
    const sub = liveQuery(async () => q()).subscribe({ next: setV, error: () => {} });
    return () => sub.unsubscribe();
  }, []); // eslint-disable-line
  return v;
}
