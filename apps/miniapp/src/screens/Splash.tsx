import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { useBoot } from '../boot.tsx';
import { useI18n } from '../i18n/index.tsx';
import { nextStep, useOnboarding } from '../state/onboarding.ts';
import { Snow, TreeArt } from '../ui/art.tsx';

export function Splash() {
  const { t, chosen } = useI18n();
  const { boot } = useBoot();
  const onboarding = useOnboarding();
  const navigate = useNavigate();
  useEffect(() => {
    if (boot.status === 'pending') return;
    navigate(nextStep(onboarding, chosen) ?? '/home', { replace: true });
  }, [boot.status, chosen, onboarding, navigate]);
  return (
    <div className="hero-glow relative -mx-edge flex flex-1 flex-col items-center justify-center gap-3 px-edge text-center" role="status" aria-live="polite">
      <Snow />
      <TreeArt className="h-64" />
      <h1 className="text-5xl text-accent-text">Archajon</h1>
      <p className="m-0 text-muted">{t('uiTagline')}</p>
      <div aria-hidden className="mt-6 flex gap-3">{[0, 1, 2, 3, 4].map((i) => <span key={i} className="dot-pulse h-3 w-3 rounded-full bg-accent" style={{ ['--i' as string]: i }} />)}</div>
      <p className="m-0 text-sm text-muted">{t('uiLoading')}</p>
    </div>
  );
}
