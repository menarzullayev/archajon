import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { useBoot } from '../boot.tsx';
import { useI18n } from '../i18n/index.tsx';
import { nextStep, useOnboarding } from '../state/onboarding.ts';
import { TreeMark } from '../ui/TreeMark.tsx';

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
    <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center" role="status" aria-live="polite">
      <TreeMark className="h-56" />
      <h1 className="text-4xl">Archajon</h1>
      <p className="text-muted">{t('uiTagline')}</p>
      <p className="text-sm text-muted">{t('uiLoading')}</p>
    </div>
  );
}
