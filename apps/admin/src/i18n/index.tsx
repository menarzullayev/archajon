import { DICTS, pickLang } from '@archajon/shared/i18n';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { errorKey } from '../api/errors.ts';
import { ADMIN_DICTS, ADMIN_LANGS, type AdminLang, type AKey } from './dict.ts';

const LANG_KEY = 'archajon.admin.lang';
const get = () => { try { return localStorage.getItem(LANG_KEY); } catch { return null; } };

export const toAdminLang = (code: string | null | undefined): AdminLang => {
  const l = pickLang(code);
  return (ADMIN_LANGS as readonly string[]).includes(l) ? (l as AdminLang) : 'uz';
};
export function fill(text: string, vars?: Record<string, string | number>): string {
  return vars ? text.replace(/\{(\w+)\}/g, (m, n: string) => (n in vars ? String(vars[n]) : m)) : text;
}

interface I18n { lang: AdminLang; setLang: (l: AdminLang) => void; t: (k: AKey, vars?: Record<string, string | number>) => string; err: (code: string) => string }
const Ctx = createContext<I18n | null>(null);

export function I18nProvider({ telegramLang, children }: { telegramLang: string | null; children: ReactNode }) {
  const [stored, setStored] = useState(get);
  const lang = toAdminLang(stored ?? telegramLang ?? (typeof navigator === 'undefined' ? null : navigator.language));
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  const value = useMemo<I18n>(() => ({
    lang,
    setLang: (l) => { try { localStorage.setItem(LANG_KEY, l); } catch { /* ignore */ } setStored(l); },
    t: (k, vars) => fill(ADMIN_DICTS[lang][k], vars),
    err: (code) => DICTS[lang][errorKey(code)],
  }), [lang]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export function useI18n(): I18n {
  const v = useContext(Ctx);
  if (!v) throw new Error('useI18n outside I18nProvider');
  return v;
}
