import Dexie, { Table } from 'dexie';

export interface OutboxItem {
  id?: number;
  kind: 'op' | 'photo';
  createdAt: number;
  tries: number;
  op?: { opId: string; table: string; key: string; op: 'upsert' | 'delete'; data?: unknown; updatedAt: number };
  photo?: { emis: string; photoId: string; mime: string; data: string; purpose?: string; deviceId?: string };
}
export interface RecordRow { id: string; table: string; key: string; data: unknown; updatedAt: number; deleted: boolean }
export interface Meta { k: string; v: unknown }

class AppDb extends Dexie {
  outbox!: Table<OutboxItem, number>;
  records!: Table<RecordRow, string>;
  meta!: Table<Meta, string>;
  constructor() {
    super((import.meta.env.VITE_DB as string | undefined) || 'aeo-markaz');
    this.version(1).stores({ outbox: '++id, kind', records: 'id, table, key', meta: 'k' });
  }
}
export const db = new AppDb();
export const getMeta = async <T,>(k: string, d: T): Promise<T> => ((await db.meta.get(k))?.v as T) ?? d;
export const setMeta = (k: string, v: unknown) => db.meta.put({ k, v });
