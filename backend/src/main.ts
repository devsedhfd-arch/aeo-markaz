import { ApiError } from './types';
import { VERSION } from './config';
import { randomHex } from './crypto';
import * as auth from './auth';
import { missingTabs, provisionSchool, resetOpened, setupSheets as setup } from './store';
import { compileMaster, installTriggers as installTrig } from './compile';
import { pull, push } from './sync';
import { upload } from './photos';
import * as devices from './devices';

function respond(obj: unknown) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function lockedProvision(emis: string, name: string) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw new ApiError('busy', 'Server busy, retry');
  try { const e = provisionSchool(emis, name); return { emis: e.emis, workbookId: e.workbookId }; } finally { lock.releaseLock(); }
}

export function handle(body: any) {
  resetOpened();
  const a = String(body && body.action);
  switch (a) {
    case 'ping': return { ok: true, t: Date.now(), version: VERSION, setUp: auth.isSetUp(), totp: auth.totpEnabled(), missingTabs: missingTabs() };
    case 'auth.setup': return auth.aeoSetup(body.passphrase);
    case 'auth.login': return auth.aeoLogin(body.passphrase, body.code);
    case 'auth.recover': return auth.aeoRecover(body.code, body.passphrase);
    case 'auth.headLogin': return auth.headLogin(body.emis, body.pin);
  }
  const s = auth.verifyToken(body.token);
  switch (a) {
    case 'auth.totp.begin': auth.requireAeo(s); return auth.totpBegin();
    case 'auth.totp.confirm': auth.requireAeo(s); return auth.totpConfirm(body.code);
    case 'head.issue': auth.requireAeo(s); return auth.headIssue(body.emis);
    case 'head.revoke': auth.requireAeo(s); return auth.headRevoke(body.emis);
    case 'sync.push': return push(s, body.ops);
    case 'sync.pull': return pull(s, body.cursors && typeof body.cursors === 'object' ? body.cursors : {});
    case 'school.provision': auth.requireAeo(s); return lockedProvision(String(body.emis), String(body.name || ''));
    case 'master.refresh': auth.requireAeo(s); return compileMaster(true);
    case 'device.register': return devices.register(s, body);
    case 'device.status': return devices.status(s, String(body.deviceId));
    case 'device.list': auth.requireAeo(s); return devices.list();
    case 'device.decide': auth.requireAeo(s); return devices.decide(String(body.emis), String(body.deviceId), String(body.decision));
    case 'photo.upload': return upload(s, body);
  }
  throw new ApiError('unknown', 'Unknown action');
}

export function doPost(e: GoogleAppsScript.Events.DoPost) {
  const t0 = Date.now();
  try {
    const body = JSON.parse(e.postData.contents);
    return respond({ ok: true, ms: Date.now() - t0, result: handle(body) });
  } catch (err) {
    const code = err instanceof ApiError ? err.code : 'error';
    // An unexpected failure gets a short reference. It is logged in full, and the user can quote the reference.
    const ref = err instanceof ApiError ? undefined : randomHex(8);
    if (ref) console.error(ref, err instanceof Error ? err.stack || err.message : String(err));
    return respond({ ok: false, code, ref, error: err instanceof ApiError ? err.message : 'Server error', ms: Date.now() - t0 });
  }
}
export function doGet() { return respond({ ok: true, service: 'aeo-markaz', hint: 'POST only' }); }
export const setupSheets = setup;
export const compile = compileMaster;
export const installTriggers = installTrig;
