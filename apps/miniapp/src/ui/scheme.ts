import { useEffect, useState } from 'react';
import { store } from '../state/storage.ts';

export const THEME_KEY = 'archajon.theme';
export type Scheme = 'dark' | 'light';
/** Stored choice, else dark: the night scene is the default look for everyone (owner decision 2026-12-19), whatever Telegram's own scheme is. */
export const pickScheme = (stored: string | null): Scheme => (stored === 'light' || stored === 'dark' ? stored : 'dark');

export type Daylight = 'day' | 'night';
/** Day runs from 07:00 to 18:00 on the person's own clock. */
export const DAY_FROM = 7;
export const DAY_TO = 18;
/** The hour (0-23) at `now` in the IANA zone `tz`; the device's own hour when the zone is missing or unknown. */
export function hourIn(tz: string | null | undefined, now: Date): number {
  try { return Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', ...(tz ? { timeZone: tz } : {}) }).format(now)) % 24; } catch { return now.getHours(); }
}
/**
 * Idea 46: the tree scenes are a bright snowy day by day and the night scene in the evening, by the person's own time zone.
 * A look the person chose always wins: a light or dark scheme they set in Settings, else a workshop theme other than the default
 * night one (its light theme is the day, the others keep their night). `nightOnly` (the e2e runs) keeps the night when nothing was chosen.
 */
export function daylightFor(o: { stored: string | null; lookTheme?: string | null | undefined; timezone?: string | null | undefined; now: Date; nightOnly?: boolean }): Daylight {
  if (o.stored === 'light') return 'day';
  if (o.stored === 'dark') return 'night';
  if (o.lookTheme && o.lookTheme !== 'night') return o.lookTheme === 'light' ? 'day' : 'night';
  if (o.nightOnly) return 'night';
  const h = hourIn(o.timezone, o.now);
  return h >= DAY_FROM && h < DAY_TO ? 'day' : 'night';
}

/** Idea 46: 'day' while the tree scene shows the daylight scene (`data-daylight` on <html>, set by useApplyScheme), else 'night'. */
export function useDaylight(): Daylight {
  const read = (): Daylight => (document.documentElement.dataset.daylight === 'day' ? 'day' : 'night');
  const [d, setD] = useState(read);
  useEffect(() => {
    const o = new MutationObserver(() => setD(read()));
    o.observe(document.documentElement, { attributes: true, attributeFilter: ['data-daylight'] });
    setD(read());
    return () => o.disconnect();
  }, []);
  return d;
}

const e2eRun = (): boolean => Boolean((window as typeof window & { __ARCHAJON_E2E__?: boolean }).__ARCHAJON_E2E__);

/** Applies the colour scheme to <html>. Pages: the stored scheme (else dark), the switch itself lives in Settings.
 *  Tree scenes (the Archa tab and friends' trees): day or night (`data-daylight`), and the scheme that goes with it (light by day).
 *  The choice is looked at again every minute and when the app comes back to the front, so the evening arrives while it is open.
 *  The look is the one on <html> (data-look-theme), so a look tried on in the workshop previews its day or night at once. */
export function useApplyScheme(treeScene = false, timezone?: string | null) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!treeScene) return undefined;
    const again = () => setTick((n) => n + 1);
    const id = window.setInterval(again, 60_000);
    document.addEventListener('visibilitychange', again);
    const look = new MutationObserver(again);
    look.observe(document.documentElement, { attributes: true, attributeFilter: ['data-look-theme'] });
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', again); look.disconnect(); };
  }, [treeScene]);
  useEffect(() => {
    const root = document.documentElement;
    const stored = store.get(THEME_KEY);
    if (!treeScene) { root.dataset.theme = pickScheme(stored); delete root.dataset.daylight; return; }
    const d = daylightFor({ stored, lookTheme: root.dataset.lookTheme, timezone, now: new Date(), nightOnly: e2eRun() });
    root.dataset.theme = d === 'day' ? 'light' : 'dark';
    root.dataset.daylight = d;
  }, [treeScene, timezone, tick]);
}
