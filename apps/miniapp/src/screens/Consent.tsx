import { useState } from 'react';
import { useNavigate } from 'react-router';
import { PRIVACY_URL, TERMS_URL } from '../config.ts';
import { useI18n } from '../i18n/index.tsx';
import { recordConsent } from '../state/compliance.ts';
import { nextStep, useOnboarding } from '../state/onboarding.ts';
import { useBackButton } from '../telegram/useBackButton.ts';
import { TreeArt } from '../ui/art.tsx';
import { Authed } from '../ui/Authed.tsx';
import { Button } from '../ui/Button.tsx';
import { Icon } from '../ui/icons.tsx';
import { CheckRow } from '../ui/Option.tsx';
import { Screen } from '../ui/Screen.tsx';
import { useToast } from '../ui/Toast.tsx';

function Box({ id, label, href, checked, onChange }: { id: string; label: string; href: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <CheckRow card id={id} checked={checked} onChange={onChange}>
      {label} <a href={href} target="_blank" rel="noreferrer" className="inline-flex min-h-6 min-w-6 items-center align-middle text-accent-text" aria-label={`${label} (link)`}><Icon name="arrowRight" size={18} className="-rotate-45" /></a>
    </CheckRow>
  );
}

export function Consent() {
  const { t, chosen } = useI18n();
  const onboarding = useOnboarding();
  const navigate = useNavigate();
  const toast = useToast();
  const [privacy, setPrivacy] = useState(onboarding.consent);
  const [terms, setTerms] = useState(onboarding.consent);
  useBackButton(() => navigate('/language', { replace: true }));
  const go = async () => {
    try { await recordConsent(); } catch { toast(t('uiErrorTitle'), 'error'); return; }
    navigate(nextStep({ ...onboarding, consent: true }, chosen) ?? '/home', { replace: true });
  };
  return (
    <Authed><Screen art={<TreeArt animate={false} className="h-36 self-center" />} title={t('uiConsentTitle')} hint={t('uiConsentHint')} footer={<Button variant="accent" disabled={!(privacy && terms)} onClick={go}>{t('uiContinue')}</Button>}>
      <Box id="consent-privacy" label={t('uiConsentPrivacy')} href={PRIVACY_URL} checked={privacy} onChange={setPrivacy} />
      <Box id="consent-terms" label={t('uiConsentTerms')} href={TERMS_URL} checked={terms} onChange={setTerms} />
    </Screen></Authed>
  );
}
