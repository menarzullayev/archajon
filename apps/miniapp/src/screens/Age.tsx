import '../styles/lazy.css';
import * as Radio from '@radix-ui/react-radio-group';
import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useI18n } from '../i18n/index.tsx';
import type { Key } from '../i18n/translate.ts';
import { recordAge } from '../state/compliance.ts';
import type { AgeBand } from '../state/onboarding.ts';
import { useBackButton } from '../telegram/useBackButton.ts';
import { Authed } from '../ui/Authed.tsx';
import { Button } from '../ui/Button.tsx';
import { Icon } from '../ui/icons.tsx';
import { ChoiceRow } from '../ui/Option.tsx';
import { Screen } from '../ui/Screen.tsx';
import { useToast } from '../ui/Toast.tsx';

const BANDS: [AgeBand, Key][] = [['u13', 'uiAgeU13'], ['13', 'uiAge13'], ['16', 'uiAge16'], ['18', 'uiAge18']];

export function Age() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const next = (useLocation().state as { next?: string } | null)?.next ?? '/home';
  const toast = useToast();
  const [band, setBand] = useState<AgeBand | null>(null);
  useBackButton(() => navigate('/consent', { replace: true, state: { next } }));
  const go = async () => {
    if (band === null) return;
    let allowed: boolean;
    try { allowed = await recordAge(band); } catch { toast(t('uiErrorTitle'), 'error'); return; }
    navigate(allowed ? next : '/under-13', { replace: true }); // nothing is stored for under-13
  };
  return (
    <Authed><Screen name="age" title={t('uiAgeTitle')} hint={t('uiAgeHint')} footer={<Button name="age.continue-button" variant="accent" disabled={band === null} onClick={go}>{t('uiContinue')}</Button>}>
      <Radio.Root value={band ?? ''} onValueChange={(v) => setBand(v as AgeBand)} aria-label={t('uiAgeTitle')} className="flex flex-col gap-2">
        {BANDS.map(([v, k]) => <ChoiceRow key={v} name={`age.band-${v}`} value={v}>{t(k)}</ChoiceRow>)}
      </Radio.Root>
      <p data-name="age.lock-note" className="m-0 flex items-center gap-2 text-sm text-muted"><Icon name="lock" size={18} />{t('uiAgeLock')}</p>
    </Screen></Authed>
  );
}
