import { LIMITS } from './config';
import { ApiError, Session } from './types';
import { appendAudit, getSheet } from './store';

/** A registered phone. The head's phone asks, the AEO approves. Only an approved phone may send camera check-ins. */
export type DeviceStatus = 'pending' | 'approved' | 'revoked';
export interface DeviceRow { emis: string; deviceId: string; label: string; status: DeviceStatus; requestedAt: number; decidedAt: number; row: number }

const ID = /^[a-f0-9]{32}$/;

function rows(): DeviceRow[] {
  const sh = getSheet('Devices');
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, 6).getValues().map((r, i) => ({
    emis: String(r[0]), deviceId: String(r[1]), label: String(r[2]), status: String(r[3]) as DeviceStatus,
    requestedAt: Number(r[4]) || 0, decidedAt: Number(r[5]) || 0, row: i + 2,
  }));
}

const cleanLabel = (v: unknown) => String(v ?? '').replace(/[^\p{L}\p{N} ._()-]/gu, '').trim().slice(0, 60) || 'Phone';

function requireHead(s: Session): string {
  if (s.role !== 'head' || !s.emis) throw new ApiError('forbidden', 'School head only');
  return s.emis;
}

/** The head's phone asks to be registered. Asking twice never makes a second row. A revoked phone stays revoked. */
export function register(s: Session, p: { deviceId: string; label?: string }) {
  const emis = requireHead(s);
  if (!ID.test(String(p.deviceId))) throw new ApiError('bad', 'Bad device id');
  const all = rows();
  const mine = all.find((d) => d.emis === emis && d.deviceId === p.deviceId);
  if (mine) return { status: mine.status };
  if (all.filter((d) => d.emis === emis && d.status === 'pending').length >= LIMITS.maxPendingDevices)
    throw new ApiError('bad', 'Too many phones waiting for approval. Ask your AEO to clear them.');
  const sh = getSheet('Devices');
  sh.getRange(sh.getLastRow() + 1, 1, 1, 6).setValues([[emis, p.deviceId, cleanLabel(p.label), 'pending', Date.now(), 0]]);
  appendAudit('head:' + emis, 'device.register', p.deviceId);
  return { status: 'pending' as DeviceStatus };
}

export function status(s: Session, deviceId: string) {
  const emis = requireHead(s);
  const d = rows().find((x) => x.emis === emis && x.deviceId === deviceId);
  return { status: (d ? d.status : 'none') as DeviceStatus | 'none' };
}

export function list() { return rows().map(({ row, ...d }) => d); }

export function decide(emis: string, deviceId: string, decision: string) {
  if (decision !== 'approve' && decision !== 'revoke') throw new ApiError('bad', 'Decision must be approve or revoke');
  const d = rows().find((x) => x.emis === emis && x.deviceId === deviceId);
  if (!d) throw new ApiError('notfound', 'No such device');
  const next: DeviceStatus = decision === 'approve' ? 'approved' : 'revoked';
  getSheet('Devices').getRange(d.row, 4, 1, 3).setValues([[next, d.requestedAt, Date.now()]]);
  appendAudit('aeo', 'device.' + decision, emis + ' ' + deviceId);
  return { emis, deviceId, status: next };
}

/** Throws unless this head's phone is registered and approved. Called before any camera check-in is stored. */
export function requireApproved(s: Session, deviceId: unknown) {
  if (s.role !== 'head') return;
  if (typeof deviceId !== 'string' || !ID.test(deviceId)) throw new ApiError('forbidden', 'This phone is not registered');
  const d = rows().find((x) => x.emis === s.emis && x.deviceId === deviceId);
  if (!d || d.status !== 'approved') throw new ApiError('forbidden', 'This phone is not approved by the AEO');
}
