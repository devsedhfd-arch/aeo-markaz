import type * as FaceApi from '@vladmandic/face-api';

/** The face model runs in the browser. It is loaded only when a face screen opens, so the rest of the app stays light. */
let api: typeof FaceApi | null = null;
let loading: Promise<typeof FaceApi> | null = null;

export async function loadEngine(): Promise<typeof FaceApi> {
  if (api) return api;
  loading ??= (async () => {
    const f = await import('@vladmandic/face-api');
    const base = `${import.meta.env.BASE_URL}models`;
    await Promise.all([f.nets.tinyFaceDetector.loadFromUri(base), f.nets.faceLandmark68TinyNet.loadFromUri(base), f.nets.faceRecognitionNet.loadFromUri(base)]);
    api = f; return f;
  })().catch((e) => { loading = null; throw e; });
  return loading;
}

export interface Face { score: number; width: number; frameWidth: number; yaw: number; descriptor: number[] }
export type Source = HTMLVideoElement | HTMLCanvasElement | HTMLImageElement;

/** Every face in the picture, biggest first. `yaw` is about 0.5 when the face looks straight at the camera. */
export async function detect(input: Source): Promise<Face[]> {
  const f = await loadEngine();
  const found = await f.detectAllFaces(input, new f.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 })).withFaceLandmarks(true).withFaceDescriptors();
  const fw = input instanceof HTMLVideoElement ? input.videoWidth : input.width;
  return found.map((d) => {
    const p = d.landmarks.positions;
    return { score: d.detection.score, width: d.detection.box.width, frameWidth: fw, yaw: (p[30].x - p[0].x) / (p[16].x - p[0].x), descriptor: Array.from(d.descriptor) };
  }).sort((a, b) => b.width - a.width);
}

// ---- Matching (pure, tested without the model) -------------------------------------------------

export interface Template { staffId: string; name: string; vecs: number[][] }
export const MATCH_DISTANCE = 0.5;   // a smaller distance means the same face; 0.6 is the library's loose default
export const MATCH_MARGIN = 0.04;    // the best match must beat the runner-up by this much

export function distance(a: number[], b: number[]): number {
  let s = 0; for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; } return Math.sqrt(s);
}
export interface Identity { staffId: string | null; name: string; dist: number; second: number }

/** Finds whose face this is. Returns staffId null when nobody is close enough, or when two people look too alike to be sure. */
export function identify(desc: number[], templates: Template[], maxDist = MATCH_DISTANCE, margin = MATCH_MARGIN): Identity {
  const scored = templates.map((t) => ({ t, d: Math.min(...t.vecs.map((v) => distance(desc, v))) })).sort((a, b) => a.d - b.d);
  if (!scored.length) return { staffId: null, name: '', dist: Infinity, second: Infinity };
  const best = scored[0], second = scored[1]?.d ?? Infinity;
  const ok = best.d < maxDist && second - best.d >= margin;
  return { staffId: ok ? best.t.staffId : null, name: best.t.name, dist: best.d, second };
}

/** Is the picture good enough to enrol? Returns a message key, or null when it is fine. */
export function enrolProblem(faces: Face[]): 'qNoFace' | 'qMany' | 'qSmall' | 'qTurn' | 'qLow' | null {
  if (faces.length === 0) return 'qNoFace';
  if (faces.length > 1) return 'qMany';
  const f = faces[0];
  if (f.score < 0.7) return 'qLow';
  if (f.width < f.frameWidth * 0.22) return 'qSmall';
  if (f.yaw < 0.25 || f.yaw > 0.75) return 'qTurn';
  return null;
}

/** Live check: the same person must be recognised in several recent frames AND the head must have moved, so a still photo is not enough. */
export interface FrameResult { staffId: string | null; yaw: number; t?: number }
export const LIVE_MIN_MATCHES = 3;
export const LIVE_MIN_YAW_RANGE = 0.12;
export function liveConfirmed(window: FrameResult[]): { staffId: string | null; recognised: boolean; moved: boolean } {
  const counts: Record<string, FrameResult[]> = {};
  window.forEach((r) => { if (r.staffId) (counts[r.staffId] ||= []).push(r); });
  const top = Object.entries(counts).sort((a, b) => b[1].length - a[1].length)[0];
  if (!top) return { staffId: null, recognised: false, moved: false };
  const ys = top[1].map((r) => r.yaw);
  const recognised = top[1].length >= LIVE_MIN_MATCHES, moved = Math.max(...ys) - Math.min(...ys) >= LIVE_MIN_YAW_RANGE;
  return { staffId: top[0], recognised, moved };
}
