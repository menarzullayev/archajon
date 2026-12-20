import '../styles/lazy.css';
import * as Radio from '@radix-ui/react-radio-group';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { gateQuery, useGate } from '../api/hooks.ts';
import { api } from '../api/index.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Key } from '../i18n/translate.ts';
import { recordAge, recordConsent } from '../state/compliance.ts';
import type { AgeBand } from '../state/onboarding.ts';
import { Button } from './Button.tsx';
import { Icon } from './icons.tsx';
import { LegalCheck } from './LegalCheck.tsx';
import { Sheet } from './Sheet.tsx';
import { useToast } from './Toast.tsx';

// the four bands as one row of short chips (the full wording is the accessible name): the sheet then fits a phone screen without scrolling
const BANDS: [AgeBand, Key, string][] = [['u13', 'uiAgeU13', '<13'], ['13', 'uiAge13', '13–15'], ['16', 'uiAge16', '16–17'], ['18', 'uiAge18', '18+']];

/**
 * The terms-and-age gate as a sheet over whatever the person was doing (onboarding v2): asked only when they act ("make my tree", the first answer sent),
 * and only for what the server still lacks. Calls the same routes as the Consent and Age screens; `onDone` runs once both are in place.
 */
export function GateSheet({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const gate = useGate(open);
  const [privacy, setPrivacy] = useState(false);
  const [terms, setTerms] = useState(false);
  const [band, setBand] = useState<AgeBand | null>(null);
  const [busy, setBusy] = useState(false);
  const d = gate.data;
  const needConsent = d ? !d.accepted : true;
  const needAge = d ? d.age.band === null : true;
  const ready = d !== undefined && (!needConsent || (privacy && terms)) && (!needAge || band !== null);

  const go = async () => {
    setBusy(true);
    try {
      if (needConsent) await recordConsent();
      if (needAge && band !== null && !(await recordAge(band))) { navigate('/under-13', { replace: true }); return; }
      await qc.fetchQuery({ ...gateQuery(api), staleTime: 0 });   // the server's word, so the screens behind the sheet open at once
      onOpenChange(false);
      onDone();
    } catch { toast(t('uiErrorTitle'), 'error'); } finally { setBusy(false); }
  };

  return (
    <Sheet name="gate.sheet" open={open} onOpenChange={onOpenChange} title={t('uiConsentTitle')} description={t('uiConsentNote')} footer={<Button name="gate.continue-button" variant="accent" className="disabled:!bg-surface disabled:border disabled:border-line" disabled={!ready || busy} onClick={() => void go()}>{t('uiContinue')}</Button>}>
      {needConsent && (
        <>
          <LegalCheck name="gate.privacy-check" id="gate-privacy" label={t('uiConsentPrivacy')} kind="privacy" checked={privacy} onChange={setPrivacy} />
          <LegalCheck name="gate.terms-check" id="gate-terms" label={t('uiConsentTerms')} kind="terms" checked={terms} onChange={setTerms} />
        </>
      )}
      {needAge && (
        <>
          <h3 data-name="gate.age-title" className="m-0 mt-1 text-h4">{t('uiAgeTitle')}</h3>
          <Radio.Root value={band ?? ''} onValueChange={(v) => setBand(v as AgeBand)} aria-label={t('uiAgeTitle')} className="grid grid-cols-4 gap-2">
            {BANDS.map(([v, k, short]) => <Radio.Item key={v} value={v} data-name={`gate.age-${v}`} aria-label={t(k)} className="press flex min-h-12 items-center justify-center rounded-(--radius-base) border-2 border-transparent bg-surface px-1 text-base font-semibold data-[state=checked]:border-accent data-[state=checked]:bg-surface-2">{short}</Radio.Item>)}
          </Radio.Root>
          <p data-name="gate.age-lock-note" className="m-0 flex items-center gap-2 text-sm text-muted"><Icon name="lock" size={18} />{t('uiAgeLock')}</p>
        </>
      )}
      <p data-name="gate.no-subscription-note" className="m-0 flex items-center gap-2 text-sm text-muted"><Icon name="check" size={18} className="text-accent-text" />{t('uiConsentNoSub')}</p>
    </Sheet>
  );
}
