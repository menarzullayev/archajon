// Owner decision 45: one of 10 splash concepts at random on every launch, never the same twice in a row.
// First ever launch (no stored key) plays the full animation; a returning visitor gets the compressed short one.

export const SPLASH_LAST_KEY = 'archajon.splash.last';
export const SPLASH_COUNT = 10;

export type SplashMode = 'full' | 'short';

export interface SplashChoice {
  concept: number;
  mode: SplashMode;
}

const isConcept = (n: number): boolean => Number.isInteger(n) && n >= 1 && n <= SPLASH_COUNT;

/** 1..10, never equal to `last` (an invalid/null `last` means any concept is allowed). */
export function pickSplash(last: number | null, rnd: () => number = Math.random): number {
  const raw = rnd();
  const r = raw >= 1 ? 1 - Number.EPSILON : raw <= 0 ? 0 : raw;
  if (!isConcept(last as number)) return Math.floor(r * SPLASH_COUNT) + 1;
  const k = Math.floor(r * (SPLASH_COUNT - 1)); // 0..8
  return k < (last as number) - 1 ? k + 1 : k + 2;
}

/** `null` when there is no stored key (or it is not a valid concept): the first ever launch. */
export function readLastSplash(storage: Pick<Storage, 'getItem'> | null = defaultStorage()): number | null {
  try {
    const raw = storage?.getItem(SPLASH_LAST_KEY);
    if (raw == null) return null;
    const n = Number(raw);
    return isConcept(n) ? n : null;
  } catch {
    return null;
  }
}

export function writeLastSplash(concept: number, storage: Pick<Storage, 'setItem'> | null = defaultStorage()): void {
  try {
    storage?.setItem(SPLASH_LAST_KEY, String(concept));
  } catch {
    // storage may be unavailable (private mode): the next launch just picks freely
  }
}

export function isFirstLaunch(last: number | null): boolean {
  return last === null;
}

export function splashMode(last: number | null): SplashMode {
  return last === null ? 'full' : 'short';
}

/** Pure choice: forced concept (test-only `?splash=N`) wins, otherwise pick avoiding `last`; mode depends on first launch. */
export function chooseSplash(last: number | null, forced: number | null = null, rnd: () => number = Math.random): SplashChoice {
  return { concept: forced !== null && isConcept(forced) ? forced : pickSplash(last, rnd), mode: splashMode(last) };
}

/** Test-only `?splash=N`; ignored outside dev or an explicit e2e flag. */
export function readForcedSplash(search: string, dev: boolean, e2e: boolean): number | null {
  if (!dev && !e2e) return null;
  const raw = new URLSearchParams(search).get('splash');
  if (raw == null || raw === '') return null;
  const n = Number(raw);
  return isConcept(n) ? n : null;
}

function defaultStorage(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
