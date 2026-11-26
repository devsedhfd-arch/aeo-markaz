import { safeEqual } from './crypto';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function b32encode(bytes: number[]): string {
  let bits = 0, val = 0, out = '';
  for (const raw of bytes) {
    val = (val << 8) | ((raw + 256) % 256); bits += 8;
    while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
export function b32decode(s: string): number[] {
  let bits = 0, val = 0; const out: number[] = [];
  for (const ch of s.replace(/[\s=-]/g, '').toUpperCase()) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error('bad base32');
    val = (val << 5) | i; bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
  }
  return out;
}

const signed = (b: number) => (b > 127 ? b - 256 : b);

/** RFC 4226 code for one counter value. Six digits, as Google Authenticator expects. */
export function hotp(secretB32: string, counter: number): string {
  const msg: number[] = [];
  let c = counter;
  for (let i = 7; i >= 0; i--) { msg[i] = signed(c % 256); c = Math.floor(c / 256); }
  const mac = Utilities.computeHmacSignature(Utilities.MacAlgorithm.HMAC_SHA_1, msg, b32decode(secretB32).map(signed))
    .map((b) => (b + 256) % 256);
  const o = mac[19] & 15;
  const n = ((mac[o] & 127) << 24) | (mac[o + 1] << 16) | (mac[o + 2] << 8) | mac[o + 3];
  return String(n % 1_000_000).padStart(6, '0');
}

/**
 * Checks a code against the current 30-second step and one step either side (clock drift). Returns the step that
 * matched, or -1. A step at or before `lastUsed` is refused, so one code can never be used twice.
 */
export function checkCode(secretB32: string, code: unknown, nowMs: number, lastUsed: number): number {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code.trim())) return -1;
  const step = Math.floor(nowMs / 30000);
  let hit = -1;
  for (let d = -1; d <= 1; d++) {
    const st = step + d;
    if (safeEqual(hotp(secretB32, st), code.trim()) && st > lastUsed) hit = Math.max(hit, st);
  }
  return hit;
}
