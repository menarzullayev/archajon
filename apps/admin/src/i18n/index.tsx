import { dirOf, pickLang } from '@archajon/shared/i18n/core';
import { errorsOf, isErrorsLoaded, loadErrors, type ErrKey } from '@archajon/shared/i18n/errors-lazy';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { errorKey } from '../api/errors.ts';
import { ADMIN_DICTS, type AdminLang, type AKey } from './dict.ts';

const LANG_KEY = 'archajon.admin.lang';
const get = () => { try { return localStorage.getItem(LANG_KEY); } catch { return null; } };

export const toAdminLang = (code: string | null | undefined): AdminLang => pickLang(code);
export function fill(text: string, vars?: Record<string, string | number>): string {
  return vars ? text.replace(/\{(\w+)\}/g, (m, n: string) => (n in vars ? String(vars[n]) : m)) : text;
}

interface I18n { lang: AdminLang; setLang: (l: AdminLang) => void; t: (k: AKey, vars?: Record<string, string | number>) => string; err: (code: string) => string }
const Ctx = createContext<I18n | null>(null);

export function I18nProvider({ telegramLang, children }: { telegramLang: string | null; children: ReactNode }) {
  const [stored, setStored] = useState(get);
  const lang = toAdminLang(stored ?? telegramLang ?? (typeof navigator === 'undefined' ? null : navigator.language));
  const [shown, setShown] = useState<AdminLang | null>(() => (isErrorsLoaded(lang) ? lang : null));
  const warned = useRef(false);
  // keep showing the old texts while a new dictionary loads; block the first render until its dictionary is in
  useEffect(() => {
    if (isErrorsLoaded(lang)) { setShown(lang); return; }
    let alive = true;
    loadErrors(lang).then(() => { if (alive) setShown(lang); }, () => {
      if (!alive) return;
      if (!warned.current) { warned.current = true; console.warn(`i18n: could not load "${lang}", falling back to uz`); }
      setShown('uz');
    });
    return () => { alive = false; };
  }, [lang]);
  useEffect(() => { if (shown) { document.documentElement.lang = shown; document.documentElement.dir = dirOf(shown); } }, [shown]);
  const value = useMemo<I18n | null>(() => shown && ({
    lang: shown,
    setLang: (l) => { try { localStorage.setItem(LANG_KEY, l); } catch { /* ignore */ } setStored(l); },
    t: (k, vars) => fill(ADMIN_DICTS[shown][k], vars),
    err: (code) => errorsOf(shown)[errorKey(code) as ErrKey],
  }), [shown]);
  if (!value) return null;
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export function useI18n(): I18n {
  const v = useContext(Ctx);
  if (!v) throw new Error('useI18n outside I18nProvider');
  return v;
}
