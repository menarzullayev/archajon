import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useBoot } from '../boot.tsx';
import { useI18n } from '../i18n/index.tsx';
import { SplashIcon } from '../ui/SplashIcon.tsx';
import type { SplashMode } from './splash/select.ts';

const NIGHT_BG = 'radial-gradient(90% 55% at 50% 42%, #0f4a4a 0%, #042424 55%, #011414 100%)';
const SLOW_BOOT_MS = 1200;
const CAP_MS = { full: 3200, short: 1200 } as const;

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The tiny selector kept in the entry bundle: reduced motion and e2e specs (unless they force a valid `?splash=N`) skip the animation. */
function skipSplash() {
  if (prefersReducedMotion()) return true;
  const e2e = Boolean((window as typeof window & { __ARCHAJON_E2E__?: boolean }).__ARCHAJON_E2E__);
  if (!e2e) return false;
  const raw = new URLSearchParams(window.location.search).get('splash');
  const n = raw ? Number(raw) : NaN;
  return !(Number.isInteger(n) && n >= 1 && n <= 10);
}

/** Owner decision 45: a random one of 10 animated concepts (never the same twice in a row), ending on the home night tree. */
export function Splash() {
  const { t } = useI18n();
  const { boot } = useBoot();
  const navigate = useNavigate();
  const [slow, setSlow] = useState(false);
  const [skip] = useState(skipSplash);
  const [done, setDone] = useState(false); // the animation finished, failed, or was tapped away
  const [loaded, setLoaded] = useState(false);
  const [mode, setMode] = useState<SplashMode | null>(null);
  const hostRef = useRef<HTMLDivElement>(null);

  // the loading line appears only when boot takes longer than 1.2 s
  useEffect(() => {
    if (boot.status !== 'pending') return undefined;
    const id = window.setTimeout(() => setSlow(true), SLOW_BOOT_MS);
    return () => window.clearTimeout(id);
  }, [boot.status]);

  // load the player and the chosen concept on demand (lazy chunks); the static SplashIcon shows while they load
  useEffect(() => {
    if (skip) return undefined;
    const host = hostRef.current;
    if (!host) return undefined;
    let disposed = false;
    let player: { stop(): void } | null = null;
    import('./splash/player.ts')
      .then(({ startSplash }) => {
        if (disposed) return;
        try {
          const p = startSplash(host, () => { if (!disposed) setLoaded(true); }, () => { if (!disposed) setDone(true); });
          player = p;
          setMode(p.mode);
        } catch {
          setDone(true);
        }
      }, () => { if (!disposed) setDone(true); });
    return () => {
      disposed = true;
      player?.stop();
    };
  }, [skip]);

  const bootDone = boot.status !== 'pending';

  // /home opens when BOTH boot and the animation are done; a tap skips the rest once boot is done;
  // a hard cap after boot finishes always navigates (3.2 s full / 1.2 s short); reduced motion or e2e opens it at once.
  useEffect(() => {
    if (!bootDone) return undefined;
    if (skip || done) {
      navigate('/home', { replace: true });
      return undefined;
    }
    if (!mode) return undefined; // the player chunk decides full vs short
    const id = window.setTimeout(() => navigate('/home', { replace: true }), CAP_MS[mode]);
    return () => window.clearTimeout(id);
  }, [bootDone, skip, done, mode, navigate]);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={t('uiLoading')}
      data-name="splash.screen"
      onClick={() => setDone(true)}
      className="fixed inset-0 z-10 overflow-hidden px-edge text-center"
      style={{ background: NIGHT_BG }}
    >
      {(!loaded || skip) && (
        <div aria-hidden data-name="splash.icon" className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="splash-mark">
            <span aria-hidden className="splash-halo" />
            <SplashIcon className="splash-icon relative h-32 w-32" />
          </div>
        </div>
      )}
      <div ref={hostRef} aria-hidden className="absolute inset-0" />
      {slow && boot.status === 'pending' && (
        <p data-name="splash.loading-text" className="absolute right-0 bottom-5 left-0 m-0 text-sm text-muted">{t('uiLoading')}</p>
      )}
    </div>
  );
}
