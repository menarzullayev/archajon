import { useEffect } from 'react';
import { store } from '../state/storage.ts';

const THEME_KEY = 'archajon.theme';
export type Scheme = 'dark' | 'light';
/** Stored choice, else dark: the night scene is the default look for everyone (owner decision 2026-12-19), whatever Telegram's own scheme is. */
export const pickScheme = (stored: string | null): Scheme => (stored === 'light' || stored === 'dark' ? stored : 'dark');

/** Applies the stored colour scheme (else dark) to <html>; the switch itself lives in Settings. `night`: the Archa tab is a night scene for everyone, so it is dark there whatever was chosen. */
export function useApplyScheme(night = false) {
  useEffect(() => { document.documentElement.dataset.theme = night ? 'dark' : pickScheme(store.get(THEME_KEY)); }, [night]);
}
