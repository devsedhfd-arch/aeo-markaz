import { LIMITS } from './config';
import { ApiError, Session } from './types';
import { masterFolder } from './store';
import { requireApproved } from './devices';

const ROOT = 'AEO Markaz Photos';

function childFolder(parent: GoogleAppsScript.Drive.Folder, name: string) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
/** Photos sit in the same Drive folder as the master workbook, one sub-folder per school and month. */
function rootFolder() { return childFolder(masterFolder(), ROOT); }

/** Finds or creates the school's month folder. Under the lock, so twenty uploads at once cannot each create their own copy of the same folder. */
function targetFolder(emis: string, sub: string) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(LIMITS.lockWaitMs)) throw new ApiError('busy', 'Server busy, retry');
  try { const school = childFolder(rootFolder(), emis); return childFolder(sub ? childFolder(school, sub) : school, new Date().toISOString().slice(0, 7)); } finally { lock.releaseLock(); }
}

/** One folder per school. File name is the client's photoId, so a retried upload returns the same file. */
export function upload(s: Session, p: { emis: string; photoId: string; mime: string; data: string; purpose?: string; deviceId?: string }) {
  if (!/^\d{8}$/.test(String(p.emis))) throw new ApiError('bad', 'Bad school code');
  if (s.role === 'head' && s.emis !== p.emis) throw new ApiError('forbidden', 'Not your school');
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(String(p.photoId))) throw new ApiError('bad', 'Bad photo id');
  if (p.mime !== 'image/jpeg' && p.mime !== 'image/png') throw new ApiError('bad', 'Only JPEG or PNG');
  if (typeof p.data !== 'string' || p.data.length > LIMITS.maxPhotoBase64) throw new ApiError('toolarge', 'Photo too large');
  if (p.purpose === 'checkin') requireApproved(s, p.deviceId);
  const folder = targetFolder(p.emis, p.purpose === 'checkin' ? 'Checkins' : '');
  const name = p.photoId + (p.mime === 'image/png' ? '.png' : '.jpg');
  const found = folder.getFilesByName(name);
  if (found.hasNext()) return { fileId: found.next().getId(), duplicate: true };
  const blob = Utilities.newBlob(Utilities.base64Decode(p.data), p.mime, name);
  return { fileId: folder.createFile(blob).getId(), duplicate: false };
}
