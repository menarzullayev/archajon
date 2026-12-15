import * as Radio from '@radix-ui/react-radio-group';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useI18n } from '../i18n/index.tsx';
import type { Key } from '../i18n/translate.ts';
import { recordAge } from '../state/compliance.ts';
import type { AgeBand } from '../state/onboarding.ts';
import { useBackButton } from '../telegram/useBackButton.ts';
import { Authed } from '../ui/Authed.tsx';
import { Button } from '../ui/Button.tsx';
import { ChoiceRow } from '../ui/Option.tsx';
import { Screen } from '../ui/Screen.tsx';
import { useToast } from '../ui/Toast.tsx';

const BANDS: [AgeBand, Key][] = [['u13', 'uiAgeU13'], ['13', 'uiAge13'], ['16', 'uiAge16'], ['18', 'uiAge18']];

export function Age() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const [band, setBand] = useState<AgeBand | null>(null);
  useBackButton(() => navigate('/consent', { replace: true }));
  const go = async () => {
    if (band === null) return;
    let allowed: boolean;
    try { allowed = await recordAge(band); } catch { toast(t('uiErrorTitle'), 'error'); return; }
    navigate(allowed ? '/home' : '/under-13', { replace: true }); // nothing is stored for under-13
  };
  return (
    <Authed><Screen title={t('uiAgeTitle')} hint={t('uiAgeHint')} footer={<Button variant="accent" disabled={band === null} onClick={go}>{t('uiContinue')}</Button>}>
      <Radio.Root value={band ?? ''} onValueChange={(v) => setBand(v as AgeBand)} aria-label={t('uiAgeTitle')} className="flex flex-col gap-2">
        {BANDS.map(([v, k]) => <ChoiceRow key={v} value={v}>{t(k)}</ChoiceRow>)}
      </Radio.Root>
    </Screen></Authed>
  );
}
