import { ApiFailure } from './api';
import { roleWords } from './store';

export type Lang = 'en' | 'ur';
const M: Record<string, { en: string; ur: string }> = {
  network: { en: 'No internet. Your work is saved on this phone and will be sent later.', ur: 'انٹرنیٹ نہیں ہے۔ آپ کا کام اس فون میں محفوظ ہے اور بعد میں بھیج دیا جائے گا۔' },
  timeout: { en: 'The server is slow. Your work is saved. Tap Retry.', ur: 'سرور سست ہے۔ آپ کا کام محفوظ ہے۔ دوبارہ کوشش کریں۔' },
  busy: { en: 'The server is busy. Please try again in a minute.', ur: 'سرور مصروف ہے۔ ایک منٹ بعد دوبارہ کوشش کریں۔' },
  locked: { en: 'Too many wrong attempts. Please wait 15 minutes.', ur: 'بہت زیادہ غلط کوششیں۔ 15 منٹ انتظار کریں۔' },
  badcreds: { en: 'Wrong username, password, code or PIN.', ur: 'یوزر نیم، پاس ورڈ، کوڈ یا پن غلط ہے۔' },
  auth: { en: 'Please sign in again.', ur: 'براہ کرم دوبارہ سائن ان کریں۔' },
  forbidden: { en: 'You do not have permission for this.', ur: 'آپ کو اس کی اجازت نہیں ہے۔' },
  notfound: { en: 'Not found.', ur: 'نہیں ملا۔' },
  toolarge: { en: 'The photo is too large. Take it again closer or in better light.', ur: 'تصویر بہت بڑی ہے۔ دوبارہ لیں۔' },
  badresponse: { en: 'The server sent an unreadable reply. Tell your CMO.', ur: 'سرور کا جواب سمجھ نہیں آیا۔ اپنے سی ایم او کو بتائیں۔' },
  setup: { en: 'This markaz is not set up yet. Tell your CMO.', ur: 'یہ مرکز ابھی تیار نہیں۔ اپنے سی ایم او کو بتائیں۔' },
  error: { en: 'Something went wrong on the server.', ur: 'سرور پر کوئی خرابی ہوئی۔' },
};

/** A message a head can act on. Unexpected errors carry a short reference the CMO can look up in the logs. */
export function friendly(e: unknown, lang: Lang = 'en'): string {
  const f = e instanceof ApiFailure ? e : new ApiFailure('error', String(e));
  const base = roleWords((M[f.code] ?? M.error)[lang]);
  return f.ref ? `${base} (${lang === 'ur' ? 'حوالہ' : 'ref'} ${f.ref})` : base;
}

/** Warns when the deployed backend is older or newer than this app expects. */
export function versionProblem(server: string | undefined, expected: string, lang: Lang = 'en'): string | null {
  if (!server) return lang === 'ur' ? 'سرور کا ورژن معلوم نہیں۔ نئی ڈپلائمنٹ کریں۔' : 'Server version unknown. Deploy a new version of the backend.';
  return server.split('.').slice(0, 2).join('.') === expected ? null
    : (lang === 'ur' ? `سرور پرانا ہے (${server})۔ ڈپلائمنٹ > نیا ورژن بنائیں۔` : `The backend is on version ${server} but this app expects ${expected}.x. In Apps Script use Deploy > Manage deployments > Edit > New version.`);
}
