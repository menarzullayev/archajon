import { loadConcept, type PlayHandle } from './load.ts';
import { chooseSplash, readForcedSplash, readLastSplash, writeLastSplash, type SplashMode } from './select.ts';

export interface SplashPlayer {
  mode: SplashMode;
  stop(): void;
}

/** Picks the concept, stores it for the next launch and plays it in `host` (lazy: the entry bundle only keeps the static icon). */
export function startSplash(host: HTMLElement, onReady: () => void, onDone: () => void): SplashPlayer {
  const last = readLastSplash();
  const e2e = Boolean((window as typeof window & { __ARCHAJON_E2E__?: boolean }).__ARCHAJON_E2E__);
  const forced = readForcedSplash(window.location.search, import.meta.env.DEV, e2e);
  const choice = chooseSplash(last, forced);
  writeLastSplash(choice.concept);
  let disposed = false;
  let handle: PlayHandle | null = null;
  loadConcept(choice.concept).then(
    (mod) => {
      if (disposed) return;
      try {
        handle = mod.play(host, { mode: choice.mode, reducedMotion: false });
        onReady();
        handle.done.then(() => { if (!disposed) onDone(); });
      } catch {
        onDone();
      }
    },
    () => { if (!disposed) onDone(); },
  );
  return {
    mode: choice.mode,
    stop: () => { disposed = true; handle?.dispose(); },
  };
}
