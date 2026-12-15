import * as Radio from '@radix-ui/react-radio-group';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useI18n } from '../i18n/index.tsx';
import type { Key } from '../i18n/translate.ts';
import { recordAge } from '../state/compliance.ts';
import type { AgeBand } from '../state/onboarding.ts';
import { useBackButton } from '../telegram/useBackButton.ts';
import { Button } from '../ui/Button.tsx';
import { Screen } from '../ui/Screen.tsx';

const BANDS: [AgeBand, Key][] = [['u13', 'uiAgeU13'], ['13', 'uiAge13'], ['16', 'uiAge16'], ['18', 'uiAge18']];

export function Age() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [band, setBand] = useState<AgeBand | null>(null);
  useBackButton(() => navigate('/consent', { replace: true }));
  const go = async () => {
    if (band === null) return;
    await recordAge(band);
    navigate(band === 'u13' ? '/under-13' : '/home', { replace: true }); // nothing is stored for under-13
  };
  return (
    <Screen title={t('uiAgeTitle')} hint={t('uiAgeHint')} footer={<Button disabled={band === null} onClick={go}>{t('uiContinue')}</Button>}>
      <Radio.Root value={band ?? ''} onValueChange={(v) => setBand(v as AgeBand)} aria-label={t('uiAgeTitle')} className="flex flex-col gap-2">
        {BANDS.map(([v, k]) => (
          <Radio.Item key={v} value={v} className="flex min-h-12 items-center justify-between rounded-(--radius-base) border border-line bg-surface px-4 text-left text-lg data-[state=checked]:border-accent data-[state=checked]:bg-surface-2">
            <span>{t(k)}</span><Radio.Indicator aria-hidden className="text-accent">●</Radio.Indicator>
          </Radio.Item>
        ))}
      </Radio.Root>
    </Screen>
  );
}
