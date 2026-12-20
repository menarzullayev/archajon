import '../styles/lazy.css';
import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useI18n } from '../i18n/index.tsx';
import { recordConsent } from '../state/compliance.ts';
import { gateStep, useOnboarding } from '../state/onboarding.ts';
import { useBackButton } from '../telegram/useBackButton.ts';
import { TreeArt } from '../ui/art.tsx';
import { Authed } from '../ui/Authed.tsx';
import { Button } from '../ui/Button.tsx';
import { Icon } from '../ui/icons.tsx';
import { LegalCheck } from '../ui/LegalCheck.tsx';
import { Screen } from '../ui/Screen.tsx';
import { useToast } from '../ui/Toast.tsx';

export function Consent() {
  const { t } = useI18n();
  const onboarding = useOnboarding();
  const navigate = useNavigate();
  const next = (useLocation().state as { next?: string } | null)?.next ?? '/home';   // where the person was going when the gate stopped them
  const toast = useToast();
  const [privacy, setPrivacy] = useState(onboarding.consent);
  const [terms, setTerms] = useState(onboarding.consent);
  useBackButton(() => navigate('/home', { replace: true }));
  const go = async () => {
    try { await recordConsent(); } catch { toast(t('uiErrorTitle'), 'error'); return; }
    const more = gateStep({ ...onboarding, consent: true });
    navigate(more ?? next, { replace: true, state: { next } });
  };
  return (
    <Authed><Screen name="consent" art={<TreeArt name="consent.art" animate={false} className="h-52 self-center" />} title={t('uiConsentTitle')} hint={t('uiConsentHint')} footer={<Button name="consent.continue-button" variant="accent" disabled={!(privacy && terms)} onClick={go}>{t('uiContinue')}</Button>}>
      <p data-name="consent.note" className="m-0 rounded-(--radius-base) bg-surface p-4 text-sm text-muted">{t('uiConsentNote')}</p>
      <LegalCheck name="consent.privacy-check" id="consent-privacy" label={t('uiConsentPrivacy')} kind="privacy" checked={privacy} onChange={setPrivacy} />
      <LegalCheck name="consent.terms-check" id="consent-terms" label={t('uiConsentTerms')} kind="terms" checked={terms} onChange={setTerms} />
      <p data-name="consent.no-subscription-note" className="m-0 flex items-center gap-2 text-sm text-muted"><Icon name="check" size={18} className="text-accent-text" />{t('uiConsentNoSub')}</p>
    </Screen></Authed>
  );
}
