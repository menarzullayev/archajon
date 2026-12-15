import * as Checkbox from '@radix-ui/react-checkbox';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { PRIVACY_URL, TERMS_URL } from '../config.ts';
import { useI18n } from '../i18n/index.tsx';
import { recordConsent } from '../state/compliance.ts';
import { nextStep, useOnboarding } from '../state/onboarding.ts';
import { useBackButton } from '../telegram/useBackButton.ts';
import { Button } from '../ui/Button.tsx';
import { Screen } from '../ui/Screen.tsx';

function Box({ id, label, href, checked, onChange }: { id: string; label: string; href: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start gap-3 rounded-(--radius-base) border border-line bg-surface p-4">
      <Checkbox.Root id={id} checked={checked} onCheckedChange={(v) => onChange(v === true)} className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border-2 border-accent data-[state=checked]:bg-accent">
        <Checkbox.Indicator className="font-bold text-accent-ink">✓</Checkbox.Indicator>
      </Checkbox.Root>
      <label htmlFor={id} className="flex-1">{label} <a href={href} target="_blank" rel="noreferrer" className="text-accent underline" aria-label={`${label} (link)`}>↗</a></label>
    </div>
  );
}

export function Consent() {
  const { t, chosen } = useI18n();
  const onboarding = useOnboarding();
  const navigate = useNavigate();
  const [privacy, setPrivacy] = useState(onboarding.consent);
  const [terms, setTerms] = useState(onboarding.consent);
  useBackButton(() => navigate('/language', { replace: true }));
  const go = async () => { await recordConsent(); navigate(nextStep({ ...onboarding, consent: true }, chosen) ?? '/home', { replace: true }); };
  return (
    <Screen title={t('uiConsentTitle')} hint={t('uiConsentHint')} footer={<Button disabled={!(privacy && terms)} onClick={go}>{t('uiContinue')}</Button>}>
      <Box id="consent-privacy" label={t('uiConsentPrivacy')} href={PRIVACY_URL} checked={privacy} onChange={setPrivacy} />
      <Box id="consent-terms" label={t('uiConsentTerms')} href={TERMS_URL} checked={terms} onChange={setTerms} />
    </Screen>
  );
}
