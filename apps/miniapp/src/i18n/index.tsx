import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { isLoaded, loadLang } from '@archajon/shared/i18n/lazy';
import { store } from '../state/storage.ts';
import { dirOf, initialLang, translate, type Key, type Lang } from './translate.ts';

const LANG_KEY = 'archajon.lang';
interface I18n { lang: Lang; setLang: (l: Lang) => void; adopt: (saved: string | null) => void; t: (k: Key, vars?: Record<string, string | number>) => string }
const Ctx = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [stored, setStored] = useState(() => store.get(LANG_KEY));
  const [saved, setSaved] = useState<string | null>(null);
  const lang = initialLang(stored, saved);
  const [shown, setShown] = useState<Lang | null>(() => (isLoaded(lang) ? lang : null));
  const warned = useRef(false);
  // keep showing the old texts while a new dictionary loads; block the first render until its dictionary is in
  useEffect(() => {
    if (isLoaded(lang)) { setShown(lang); return; }
    let alive = true;
    loadLang(lang).then(() => { if (alive) setShown(lang); }, () => {
      if (!alive) return;
      if (!warned.current) { warned.current = true; console.warn(`i18n: could not load "${lang}", falling back to uz`); }
      setShown('uz');
    });
    return () => { alive = false; };
  }, [lang]);
  useEffect(() => { if (shown) { document.documentElement.lang = shown; document.documentElement.dir = dirOf(shown); } }, [shown]);
  const value = useMemo<I18n | null>(() => shown && ({
    lang: shown,
    // a choice made here is the newest word: the account value read at login no longer overrides it (the API gets it through PUT /v1/me)
    setLang: (l) => { store.set(LANG_KEY, l); setStored(l); setSaved(null); },
    adopt: setSaved,
    t: (k, vars) => translate(shown, k, vars),
  }), [shown]);
  if (!value) return null;
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18n {
  const v = useContext(Ctx);
  if (!v) throw new Error('useI18n outside I18nProvider');
  return v;
}
