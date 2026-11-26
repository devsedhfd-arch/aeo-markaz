export type Role = 'aeo' | 'head';
export interface Session { role: Role; emis: string | null; exp: number }
export interface Op {
  opId: string;
  table: string;
  key: string;
  op: 'upsert' | 'delete';
  data?: unknown;
  updatedAt: number;
}
export class ApiError extends Error {
  constructor(public code: string, message: string) { super(message); }
}
