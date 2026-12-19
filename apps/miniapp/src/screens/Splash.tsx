import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useBoot } from '../boot.tsx';
import { useI18n } from '../i18n/index.tsx';
import { SplashIcon } from '../ui/SplashIcon.tsx';

const NIGHT_BG = 'radial-gradient(90% 55% at 50% 42%, #0f4a4a 0%, #042424 55%, #011414 100%)';
const SLOW_BOOT_MS = 1200;
const DISSOLVE_MS = 350;

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function Splash() {
  const { t } = useI18n();
  const { boot } = useBoot();
  const navigate = useNavigate();
  const [slow, setSlow] = useState(false);
  const [leaving, setLeaving] = useState(false);

  // the loading line appears only when boot takes longer than 1.2 s
  useEffect(() => {
    if (boot.status !== 'pending') return undefined;
    const id = window.setTimeout(() => setSlow(true), SLOW_BOOT_MS);
    return () => window.clearTimeout(id);
  }, [boot.status]);

  // when boot finishes the icon dissolves (scale up + fade, 350 ms), then /home takes over the same night sky
  useEffect(() => {
    if (boot.status === 'pending') return undefined;
    if (prefersReducedMotion()) { navigate('/home', { replace: true }); return undefined; }
    setLeaving(true);
    const id = window.setTimeout(() => navigate('/home', { replace: true }), DISSOLVE_MS);
    return () => window.clearTimeout(id);
  }, [boot.status, navigate]);

  return (
    <div role="status" aria-live="polite" aria-label={t('uiLoading')} className="fixed inset-0 z-10 flex items-center justify-center px-edge text-center" style={{ background: NIGHT_BG }}>
      <div className={`splash-mark ${leaving ? 'splash-leaving' : ''}`}>
        <span aria-hidden className="splash-halo" />
        <SplashIcon className="splash-icon relative h-32 w-32" />
        {slow && boot.status === 'pending' && <p className="absolute top-full left-1/2 mt-5 w-max -translate-x-1/2 text-sm text-muted">{t('uiLoading')}</p>}
      </div>
    </div>
  );
}
