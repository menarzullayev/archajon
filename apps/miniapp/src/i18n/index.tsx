import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { store } from '../state/storage.ts';
import { dirOf, initialLang, translate, type Key, type Lang } from './translate.ts';

const LANG_KEY = 'archajon.lang';
interface I18n { lang: Lang; setLang: (l: Lang) => void; t: (k: Key, vars?: Record<string, string | number>) => string; chosen: boolean }
const Ctx = createContext<I18n | null>(null);

export function I18nProvider({ telegramLang, children }: { telegramLang: string | null; children: ReactNode }) {
  const [stored, setStored] = useState(() => store.get(LANG_KEY));
  const lang = initialLang(stored, telegramLang, typeof navigator === 'undefined' ? null : navigator.language);
  useEffect(() => { document.documentElement.lang = lang; document.documentElement.dir = dirOf(lang); }, [lang]);
  const value = useMemo<I18n>(() => ({
    lang, chosen: stored !== null,
    setLang: (l) => { store.set(LANG_KEY, l); setStored(l); },
    t: (k, vars) => translate(lang, k, vars),
  }), [lang, stored]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18n {
  const v = useContext(Ctx);
  if (!v) throw new Error('useI18n outside I18nProvider');
  return v;
}
