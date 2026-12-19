import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useBoot } from '../boot.tsx';
import { useI18n } from '../i18n/index.tsx';
import { SplashIcon } from '../ui/SplashIcon.tsx';
import { loadConcept, type PlayHandle } from './splash/load.ts';
import { chooseSplash, readForcedSplash, readLastSplash, writeLastSplash } from './splash/select.ts';

const NIGHT_BG = 'radial-gradient(90% 55% at 50% 42%, #0f4a4a 0%, #042424 55%, #011414 100%)';
const SLOW_BOOT_MS = 1200;
const CAP_MS = { full: 3200, short: 1200 } as const;

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function initialChoice() {
  const last = readLastSplash();
  const e2e = Boolean((window as typeof window & { __ARCHAJON_E2E__?: boolean }).__ARCHAJON_E2E__);
  const forced = readForcedSplash(window.location.search, import.meta.env.DEV, e2e);
  return chooseSplash(last, forced);
}

/** Owner decision 45: a random one of 10 animated concepts (never the same twice in a row), ending on the home night tree. */
export function Splash() {
  const { t } = useI18n();
  const { boot } = useBoot();
  const navigate = useNavigate();
  const [slow, setSlow] = useState(false);
  const [choice] = useState(initialChoice);
  const [reduced] = useState(prefersReducedMotion);
  const [animDone, setAnimDone] = useState(false);
  const [skipped, setSkipped] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const hostRef = useRef<HTMLDivElement>(null);

  // the choice is stored for the next launch (short mode + never the same concept twice in a row)
  useEffect(() => { writeLastSplash(choice.concept); }, [choice.concept]);

  // the loading line appears only when boot takes longer than 1.2 s
  useEffect(() => {
    if (boot.status !== 'pending') return undefined;
    const id = window.setTimeout(() => setSlow(true), SLOW_BOOT_MS);
    return () => window.clearTimeout(id);
  }, [boot.status]);

  // load the chosen concept on demand (its own lazy chunk); the static SplashIcon shows while it loads
  useEffect(() => {
    if (reduced) return undefined;
    const host = hostRef.current;
    if (!host) return undefined;
    let disposed = false;
    let handle: PlayHandle | null = null;
    loadConcept(choice.concept).then(
      (mod) => {
        if (disposed) return;
        try {
          handle = mod.play(host, { mode: choice.mode, reducedMotion: false });
          setLoaded(true);
          handle.done.then(() => { if (!disposed) setAnimDone(true); });
        } catch {
          setAnimDone(true);
        }
      },
      () => { if (!disposed) setAnimDone(true); },
    );
    return () => {
      disposed = true;
      handle?.dispose();
    };
  }, [choice, reduced]);

  const bootDone = boot.status !== 'pending';

  // /home opens when BOTH boot and the animation are done; a tap skips the rest once boot is done;
  // a hard cap after boot finishes always navigates (3.2 s full / 1.2 s short); reduced motion navigates at once.
  useEffect(() => {
    if (!bootDone) return undefined;
    if (reduced || skipped || animDone) {
      navigate('/home', { replace: true });
      return undefined;
    }
    const id = window.setTimeout(() => navigate('/home', { replace: true }), CAP_MS[choice.mode]);
    return () => window.clearTimeout(id);
  }, [bootDone, reduced, skipped, animDone, choice.mode, navigate]);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={t('uiLoading')}
      onClick={() => setSkipped(true)}
      className="fixed inset-0 z-10 overflow-hidden px-edge text-center"
      style={{ background: NIGHT_BG }}
    >
      {(!loaded || reduced) && (
        <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="splash-mark">
            <span aria-hidden className="splash-halo" />
            <SplashIcon className="splash-icon relative h-32 w-32" />
          </div>
        </div>
      )}
      <div ref={hostRef} aria-hidden className="absolute inset-0" />
      {slow && boot.status === 'pending' && (
        <p className="absolute right-0 bottom-5 left-0 m-0 text-sm text-muted">{t('uiLoading')}</p>
      )}
    </div>
  );
}
