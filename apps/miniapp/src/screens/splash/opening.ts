import { store } from '../../state/storage.ts';
import { readForcedSplash, writeLastSplash } from './select.ts';

// Idea 5 (owner decision 2026-12-21): the first opening is a short film, once per device. Later openings play one of the ten short concepts.
const SEEN_KEY = 'archajon.opening.seen';
export const OPENING_MS = 6200;
export const OPENING_STILL_MS = 3000;   // reduced motion: the last picture, still

/** Due on the very first opening, but never on the way to something: a friend's link must open the friend's tree at once. `?opening=1` (dev, e2e) shows it on demand. */
export function openingDue(startParam: string | null, e2e: boolean): boolean {
  if (typeof window === 'undefined') return false;
  if ((e2e || import.meta.env.DEV) && new URLSearchParams(window.location.search).get('opening') === '1') return true;
  if (e2e || startParam || readForcedSplash(window.location.search, import.meta.env.DEV, e2e) !== null) return false;
  return store.get(SEEN_KEY) === null && store.get('archajon.splash.last') === null;   // people who already use the app are not stopped by it
}
/** Marked at the start: closing the app in the middle does not bring it back. The home tree then builds up in its short form. */
export function markOpeningSeen(): void {
  store.set(SEEN_KEY, '1');
  store.set('archajon.introSeen', '1');
  writeLastSplash(1);
}

export interface Light { x: number; y: number; d: number; size: number; gold: boolean; phase: number }
/** The lights: points inside a three-tier tree, in units of its height (y 0 = the tip, 1 = the foot). The first one is "you", `d` is the distance from it (0..1). */
export function makeLights(count: number, rnd: () => number): Light[] {
  const you = { x: 0.07, y: 0.62 };
  const out: Light[] = [];
  let far = 0;
  for (let i = 0; i < count; i++) {
    const y = i === 0 ? you.y : Math.pow(rnd(), 0.62);
    const tier = (y * 3) % 1;
    const half = 0.04 + 0.36 * y * (0.62 + 0.38 * tier);
    const x = i === 0 ? you.x : (rnd() * 2 - 1) * half;
    const d = Math.hypot(x - you.x, y - you.y);
    far = Math.max(far, d);
    out.push({ x, y, d, size: 0.7 + rnd() * 0.8, gold: i === 0 || rnd() < 0.34, phase: rnd() * 6.283 });
  }
  return out.map((l) => ({ ...l, d: l.d / far }));
}

const ease = (t: number): number => { const c = Math.min(1, Math.max(0, t)); return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2; };
export const ZOOM_START = 26;
/** The camera at `t` (0..1): it starts on one light and draws back in one move until the whole tree is in the picture. */
export function cameraAt(t: number): { zoom: number; pull: number } {
  const pull = ease((t - 0.14) / 0.6);
  return { zoom: Math.exp(Math.log(ZOOM_START) * (1 - pull)), pull };
}
/** When a light comes on (0..1 of the film): the nearest first. */
export const lightAt = (d: number): number => 0.2 + 0.42 * Math.sqrt(d);
export const captionAt = (t: number): 0 | 1 | 2 => (t < 0.27 ? 0 : t < 0.58 ? 1 : 2);
