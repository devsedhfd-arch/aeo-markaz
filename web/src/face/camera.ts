import { store } from '../store';
/** The live camera needs a secure address (https or localhost). Without it the app takes a photo and scans that instead. */
export const canLive = () => !!navigator.mediaDevices?.getUserMedia && window.isSecureContext;

export type Facing = 'user' | 'environment';
export const savedFacing = (): Facing => { try { return store.getItem('camFacing') === 'environment' ? 'environment' : 'user'; } catch { return 'user'; } };
export const saveFacing = (f: Facing) => { try { store.setItem('camFacing', f); } catch { /* ignore */ } };

export async function startCamera(video: HTMLVideoElement, facing: Facing = 'user'): Promise<MediaStream> {
  const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
  video.srcObject = s; video.muted = true; video.setAttribute('playsinline', 'true');
  await video.play();
  return s;
}
export function stopCamera(s: MediaStream | null) { s?.getTracks().forEach((t) => t.stop()); }

/** Draws a camera frame or a picked photo onto a canvas of at most `max` pixels on the long side. */
export async function toCanvas(src: File | HTMLVideoElement, max = 640): Promise<HTMLCanvasElement> {
  const w = src instanceof File ? (await createImageBitmap(src)).width : src.videoWidth;
  const h = src instanceof File ? (await createImageBitmap(src)).height : src.videoHeight;
  const k = Math.min(1, max / Math.max(w, h));
  const cv = document.createElement('canvas'); cv.width = Math.round(w * k); cv.height = Math.round(h * k);
  const ctx = cv.getContext('2d')!;
  if (src instanceof File) ctx.drawImage(await createImageBitmap(src), 0, 0, cv.width, cv.height); else ctx.drawImage(src, 0, 0, cv.width, cv.height);
  return cv;
}
export const canvasToBlob = (cv: HTMLCanvasElement, q = 0.7) => new Promise<Blob>((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), 'image/jpeg', q));
