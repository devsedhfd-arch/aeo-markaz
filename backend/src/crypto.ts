export function hex(bytes: number[]): string {
  return bytes.map((b) => ((b + 256) % 256).toString(16).padStart(2, '0')).join('');
}
export function hmacHex(value: string, key: string): string {
  return hex(Utilities.computeHmacSha256Signature(value, key));
}
export function sha256Hex(value: string): string {
  return hex(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value));
}
/** Iterated keyed hash. Apps Script has no bcrypt; lockout is the main brute-force defence. */
export function slowHash(secret: string, salt: string, iterations: number): string {
  let h = salt + secret;
  for (let i = 0; i < iterations; i++) h = hmacHex(h, salt);
  return h;
}
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
export function randomHex(len: number): string {
  let s = '';
  while (s.length < len) s += Utilities.getUuid().replace(/-/g, '');
  return s.slice(0, len);
}
