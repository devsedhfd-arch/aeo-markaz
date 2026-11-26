import { LIMITS } from './config';
import { hmacHex, randomHex, safeEqual, sha256Hex, slowHash } from './crypto';
import { ApiError, Role, Session } from './types';
import { getSheet, appendAudit } from './store';
import { b32encode, checkCode } from './totp';

const props = () => PropertiesService.getScriptProperties();
const nowSec = () => Math.floor(Date.now() / 1000);

function secret(): string {
  let s = props().getProperty('SECRET');
  if (!s) { s = randomHex(64); props().setProperty('SECRET', s); }
  return s;
}

export function issueToken(role: Role, emis: string | null): string {
  const s: Session = { role, emis, exp: nowSec() + LIMITS.tokenTtlSeconds };
  const body = Utilities.base64EncodeWebSafe(JSON.stringify(s));
  return body + '.' + hmacHex(body, secret());
}

export function verifyToken(token: unknown): Session {
  if (typeof token !== 'string' || token.indexOf('.') < 0) throw new ApiError('auth', 'Sign in required');
  const [body, sig] = token.split('.');
  if (!safeEqual(sig, hmacHex(body, secret()))) throw new ApiError('auth', 'Invalid session');
  const bytes = Utilities.base64DecodeWebSafe(body);
  const s = JSON.parse(Utilities.newBlob(bytes).getDataAsString()) as Session;
  if (s.exp < nowSec()) throw new ApiError('auth', 'Session expired');
  return s;
}

function lockKey(id: string) { return 'fail:' + id; }
function checkLockout(id: string) {
  const n = Number(CacheService.getScriptCache().get(lockKey(id)) || '0');
  if (n >= LIMITS.maxFailedLogins) throw new ApiError('locked', 'Too many attempts. Try again in 15 minutes.');
}
function recordFailure(id: string) {
  const c = CacheService.getScriptCache();
  const n = Number(c.get(lockKey(id)) || '0') + 1;
  c.put(lockKey(id), String(n), LIMITS.lockoutSeconds);
}
function clearFailures(id: string) { CacheService.getScriptCache().remove(lockKey(id)); }

function recoveryCode(): string {
  const h = randomHex(20).toUpperCase();
  return [h.slice(0, 5), h.slice(5, 10), h.slice(10, 15), h.slice(15, 20)].join('-');
}

function setPassphrase(pass: string): string {
  if (typeof pass !== 'string' || pass.length < 10) throw new ApiError('weak', 'Passphrase needs at least 10 characters');
  const salt = randomHex(32);
  const code = recoveryCode();
  const rsalt = randomHex(32);
  const p = props();
  p.setProperty('PASS_SALT', salt);
  p.setProperty('PASS_HASH', slowHash(pass, salt, LIMITS.hashIterations));
  p.setProperty('REC_SALT', rsalt);
  p.setProperty('REC_HASH', slowHash(code, rsalt, LIMITS.hashIterations));
  return code;
}

export function isSetUp(): boolean { return !!props().getProperty('PASS_HASH'); }

export function aeoSetup(pass: string) {
  if (isSetUp()) throw new ApiError('exists', 'Already set up');
  const code = setPassphrase(pass);
  appendAudit('aeo', 'setup', 'passphrase created');
  return { recoveryCode: code, token: issueToken('aeo', null) };
}

export function totpEnabled(): boolean { return !!props().getProperty('TOTP_SECRET'); }

/** Checks an authenticator code against a secret and records the step so the same code cannot be reused. */
function codeOk(secret: string, code: unknown): boolean {
  const last = Number(props().getProperty('TOTP_LAST') || '0');
  const hit = checkCode(secret, code, Date.now(), last);
  if (hit < 0) return false;
  props().setProperty('TOTP_LAST', String(hit));
  return true;
}

export function aeoLogin(pass: string, code?: string) {
  checkLockout('aeo');
  const p = props();
  if (totpEnabled()) {
    // Once an authenticator is linked, the passphrase no longer opens the door.
    if (!codeOk(p.getProperty('TOTP_SECRET')!, code)) { recordFailure('aeo'); throw new ApiError('badcreds', 'Wrong code'); }
    clearFailures('aeo');
    return { token: issueToken('aeo', null) };
  }
  const salt = p.getProperty('PASS_SALT'), hash = p.getProperty('PASS_HASH');
  if (!salt || !hash) throw new ApiError('setup', 'Not set up yet');
  if (typeof pass !== 'string' || !safeEqual(slowHash(pass, salt, LIMITS.hashIterations), hash)) {
    recordFailure('aeo');
    throw new ApiError('badcreds', 'Wrong passphrase');
  }
  clearFailures('aeo');
  return { token: issueToken('aeo', null) };
}

function newRecoveryCode(): string {
  const code = recoveryCode(), rsalt = randomHex(32), p = props();
  p.setProperty('REC_SALT', rsalt);
  p.setProperty('REC_HASH', slowHash(code, rsalt, LIMITS.hashIterations));
  return code;
}

/** Starts linking an authenticator app. Nothing changes until the first code is confirmed. */
export function totpBegin() {
  if (totpEnabled()) throw new ApiError('exists', 'An authenticator is already linked');
  const bytes: number[] = [];
  const hexs = randomHex(40);
  for (let i = 0; i < 40; i += 2) bytes.push(parseInt(hexs.slice(i, i + 2), 16));
  const secret = b32encode(bytes);
  props().setProperty('TOTP_PENDING', secret);
  const uri = 'otpauth://totp/AEO%20Markaz:aeo?secret=' + secret + '&issuer=AEO%20Markaz&digits=6&period=30';
  return { secret, uri };
}

/** Links the authenticator once the AEO proves it shows the right code. Also replaces the recovery code, which is shown once. */
export function totpConfirm(code: string) {
  const secret = props().getProperty('TOTP_PENDING');
  if (!secret) throw new ApiError('bad', 'Start setup first');
  checkLockout('aeo');
  if (!codeOk(secret, code)) { recordFailure('aeo'); throw new ApiError('badcreds', 'Wrong code'); }
  clearFailures('aeo');
  props().setProperty('TOTP_SECRET', secret);
  props().deleteProperty('TOTP_PENDING');
  const rc = newRecoveryCode();
  appendAudit('aeo', 'totp.enable', 'authenticator linked');
  return { recoveryCode: rc };
}

export function aeoRecover(code: string, newPass?: string) {
  checkLockout('rec');
  const p = props();
  const rsalt = p.getProperty('REC_SALT'), rhash = p.getProperty('REC_HASH');
  if (!rsalt || !rhash || typeof code !== 'string' ||
      !safeEqual(slowHash(code.trim().toUpperCase(), rsalt, LIMITS.hashIterations), rhash)) {
    recordFailure('rec');
    throw new ApiError('badcreds', 'Wrong recovery code');
  }
  clearFailures('rec');
  if (totpEnabled() && !newPass) {
    // Lost phone: the recovery code unlinks the authenticator. The AEO links a new one right after signing in.
    props().deleteProperty('TOTP_SECRET'); props().deleteProperty('TOTP_LAST'); props().deleteProperty('TOTP_PENDING');
    const rc = newRecoveryCode();
    props().setProperty('SECRET', randomHex(64));
    appendAudit('aeo', 'recover', 'authenticator unlinked with recovery code');
    return { recoveryCode: rc, token: issueToken('aeo', null), totpReset: true };
  }
  const newCode = setPassphrase(newPass as string);
  // A reset signs everyone out: the signing secret changes, so every earlier token stops working.
  props().setProperty('SECRET', randomHex(64));
  appendAudit('aeo', 'recover', 'passphrase reset with recovery code');
  return { recoveryCode: newCode, token: issueToken('aeo', null) };
}

function headRows() {
  const sh = getSheet('HeadAuth');
  const last = sh.getLastRow();
  const rows = last > 1 ? sh.getRange(2, 1, last - 1, 5).getValues() : [];
  return { sh, rows };
}

/** AEO issues (or re-issues) a head's PIN. Returned once; only a hash is stored. */
export function headIssue(emis: string) {
  if (!/^\d{8}$/.test(String(emis))) throw new ApiError('bad', 'EMIS must be 8 digits');
  const pin = String(100000 + (parseInt(randomHex(6), 16) % 900000));
  const salt = randomHex(32);
  const row = [emis, salt, slowHash(pin, salt, LIMITS.hashIterations), 1, Date.now()];
  const { sh, rows } = headRows();
  const idx = rows.findIndex((r) => String(r[0]) === emis);
  if (idx >= 0) sh.getRange(idx + 2, 1, 1, 5).setValues([row]);
  else sh.getRange(sh.getLastRow() + 1, 1, 1, 5).setValues([row]);
  appendAudit('aeo', 'head.issue', emis);
  return { emis, pin };
}

export function headRevoke(emis: string) {
  const { sh, rows } = headRows();
  const idx = rows.findIndex((r) => String(r[0]) === String(emis));
  if (idx < 0) throw new ApiError('notfound', 'No such head');
  sh.getRange(idx + 2, 4).setValue(0);
  appendAudit('aeo', 'head.revoke', String(emis));
  return { emis, active: false };
}

export function headLogin(emis: string, pin: string) {
  const id = 'head:' + emis;
  checkLockout(id);
  const { rows } = headRows();
  const r = rows.find((x) => String(x[0]) === String(emis));
  if (!r || Number(r[3]) !== 1 || typeof pin !== 'string' ||
      !safeEqual(slowHash(pin, String(r[1]), LIMITS.hashIterations), String(r[2]))) {
    recordFailure(id);
    throw new ApiError('badcreds', 'Wrong school code or PIN');
  }
  clearFailures(id);
  return { token: issueToken('head', String(emis)), emis: String(emis) };
}

export function requireAeo(s: Session) {
  if (s.role !== 'aeo') throw new ApiError('forbidden', 'AEO only');
}
export { sha256Hex };
