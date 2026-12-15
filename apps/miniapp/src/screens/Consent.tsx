import { useState } from 'react';
import { useNavigate } from 'react-router';
import { legalUrl, openLegal, type LegalKind } from '../flows/legal.ts';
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

function Box({ id, label, kind, checked, onChange }: { id: string; label: string; kind: LegalKind; checked: boolean; onChange: (v: boolean) => void }) {
  const { lang } = useI18n();
  return (
    <CheckRow card id={id} checked={checked} onChange={onChange}>
      {label} <a href={legalUrl(kind, lang)} target="_blank" rel="noreferrer" onClick={(e) => { e.preventDefault(); openLegal(kind, lang); }} className="inline-flex min-h-6 min-w-6 items-center align-middle text-accent-text" aria-label={`${label} (link)`}><Icon name="arrowRight" size={18} className="-rotate-45" /></a>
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
    <Authed><Screen art={<TreeArt animate={false} className="h-52 self-center" />} title={t('uiConsentTitle')} hint={t('uiConsentHint')} footer={<Button variant="accent" disabled={!(privacy && terms)} onClick={go}>{t('uiContinue')}</Button>}>
      <p className="m-0 rounded-(--radius-base) bg-surface p-4 text-sm text-muted">{t('uiConsentNote')}</p>
      <Box id="consent-privacy" label={t('uiConsentPrivacy')} kind="privacy" checked={privacy} onChange={setPrivacy} />
      <Box id="consent-terms" label={t('uiConsentTerms')} kind="terms" checked={terms} onChange={setTerms} />
      <p className="m-0 flex items-center gap-2 text-sm text-muted"><Icon name="check" size={18} className="text-accent-text" />{t('uiConsentNoSub')}</p>
    </Screen></Authed>
  );
}
