// Browser storage with a build-time prefix, so two builds served from one address (government and outsourced schools) never share keys.
const P = (import.meta.env.VITE_KEY_PREFIX as string | undefined) ?? '';
export const store = {
  getItem: (k: string) => localStorage.getItem(P + k),
  setItem: (k: string, v: string) => localStorage.setItem(P + k, v),
  removeItem: (k: string) => localStorage.removeItem(P + k),
};

/** Build time role word: the government-school build shows AEO, the outsourced-school build shows CMO. */
const AEO_BUILD = import.meta.env.VITE_ROLE === 'AEO';
export function roleWords(s: string): string { return AEO_BUILD ? s.replace(/CMO/g, 'AEO').replace(/سی ایم او/g, 'اے ای او') : s; }
