import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { store } from '../state/storage.ts';
import { dirOf, initialLang, translate, type Key, type Lang } from './translate.ts';

const LANG_KEY = 'archajon.lang';
interface I18n { lang: Lang; setLang: (l: Lang) => void; adopt: (saved: string | null) => void; t: (k: Key, vars?: Record<string, string | number>) => string }
const Ctx = createContext<I18n | null>(null);

/** `telegramLang`: the Telegram app language, used only while nobody has chosen one. */
export function I18nProvider({ children, telegramLang = null }: { children: ReactNode; telegramLang?: string | null }) {
  const [stored, setStored] = useState(() => store.get(LANG_KEY));
  const [saved, setSaved] = useState<string | null>(null);
  const lang = initialLang(stored, saved, telegramLang);
  useEffect(() => { document.documentElement.lang = lang; document.documentElement.dir = dirOf(lang); }, [lang]);
  const value = useMemo<I18n>(() => ({
    lang,
    // a choice made here is the newest word: the account value read at login no longer overrides it (the API gets it through PUT /v1/me)
    setLang: (l) => { store.set(LANG_KEY, l); setStored(l); setSaved(null); },
    adopt: setSaved,
    t: (k, vars) => translate(lang, k, vars),
  }), [lang]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18n {
  const v = useContext(Ctx);
  if (!v) throw new Error('useI18n outside I18nProvider');
  return v;
}
