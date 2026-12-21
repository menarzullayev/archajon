// The error texts only, per language (admin app). The admin app imports this and core.ts, never lazy.ts: lazy.ts pulls the whole Uzbek dictionary,
// and every new user-facing string would then grow the admin bundle. The full dictionaries spread these same keys in (one source).
import type { Lang } from './core.js';
import { errorsUz } from './errors/uz.js';

export type ErrKey = keyof typeof errorsUz;
type ErrDict = Record<ErrKey, string>;

const loaded: Partial<Record<Lang, ErrDict>> = { uz: errorsUz };
const loaders: Record<Exclude<Lang, 'uz'>, () => Promise<ErrDict>> = {
  ru: () => import('./errors/ru.js').then((m) => m.errorsRu),
  en: () => import('./errors/en.js').then((m) => m.errorsEn),
  kk: () => import('./errors/kk.js').then((m) => m.errorsKk),
  tg: () => import('./errors/tg.js').then((m) => m.errorsTg),
  tr: () => import('./errors/tr.js').then((m) => m.errorsTr),
  ar: () => import('./errors/ar.js').then((m) => m.errorsAr),
};
const pending: Partial<Record<Lang, Promise<void>>> = {};

export const isErrorsLoaded = (lang: Lang): boolean => loaded[lang] !== undefined;

/** Loads the error texts of `lang` once; a failed import rejects and can be retried. */
export function loadErrors(lang: Lang): Promise<void> {
  if (isErrorsLoaded(lang)) return Promise.resolve();
  const p = pending[lang] ??= loaders[lang as Exclude<Lang, 'uz'>]().then((d) => { loaded[lang] = d; });
  return p.catch((e: unknown) => { delete pending[lang]; throw e; });
}

export const errorsOf = (lang: Lang): ErrDict => loaded[lang] ?? errorsUz;
