import { queuePhoto, queueRecord } from './sync';
import { localDay } from './conn';

export const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
export const isLate = (at: Date, lateAfter: string) => hhmm(at) > lateAfter;
/** A photo picked from the camera app must be fresh. A picture chosen from the gallery is older than this. */
export const MAX_PHOTO_AGE_MS = 3 * 60_000;

/** A tiny square picture (about 3 KB) kept inside the check-in record, so the AEO sees who checked in without downloading photos. */
export async function thumbOf(blob: Blob, size = 96): Promise<string> {
  const bmp = await createImageBitmap(blob), side = Math.min(bmp.width, bmp.height);
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  cv.getContext('2d')!.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, size, size);
  return cv.toDataURL('image/jpeg', 0.55);
}

/** Minutes after the late-after time, or 0 when on time. */
export function minutesLate(at: Date, lateAfter: string): number {
  const [h, m] = lateAfter.split(':').map(Number);
  return Math.max(0, at.getHours() * 60 + at.getMinutes() - (h * 60 + m));
}

export type Pos = { lat: number; lon: number; acc: number } | null;
export function position(): Promise<Pos> {
  return new Promise((res) => {
    if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition(
      (p) => res({ lat: +p.coords.latitude.toFixed(5), lon: +p.coords.longitude.toFixed(5), acc: Math.round(p.coords.accuracy) }),
      () => res(null), { enableHighAccuracy: true, timeout: 8000, maximumAge: 60_000 });
  });
}

/** Saves one teacher's check-in and its photo. Works offline; it is sent later. */
export async function saveCheckIn(o: { emis: string; deviceId: string; staff: { id: string; name: string }; blob: Blob; lateAfter: string; method: 'face' | 'snapshot' | 'manual'; dist?: number; pos?: Pos }) {
  const at = new Date(), day = localDay(at);
  const [photoId, thumb] = await Promise.all([queuePhoto(o.emis, o.blob, { purpose: 'checkin', deviceId: o.deviceId }), thumbOf(o.blob).catch(() => '')]);
  await queueRecord(o.emis, 'CheckIns', `${day}|${o.staff.id}`, {
    staffId: o.staff.id, name: o.staff.name, day, at: at.toISOString(), photoId, deviceId: o.deviceId,
    ...(o.pos ?? {}), late: isLate(at, o.lateAfter), lateAfter: o.lateAfter, method: o.method, ...(thumb ? { thumb } : {}),
    ...(o.dist !== undefined ? { dist: +o.dist.toFixed(3) } : {}),
  });
  return { at, late: isLate(at, o.lateAfter) };
}
