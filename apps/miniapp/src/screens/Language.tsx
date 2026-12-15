import * as Radio from '@radix-ui/react-radio-group';
import { useNavigate } from 'react-router';
import { useI18n } from '../i18n/index.tsx';
import { LANG_NAMES, LANGS, type Lang } from '../i18n/translate.ts';
import { nextStep, useOnboarding } from '../state/onboarding.ts';
import { Button } from '../ui/Button.tsx';
import { Screen } from '../ui/Screen.tsx';

export function Language() {
  const { t, lang, setLang } = useI18n();
  const onboarding = useOnboarding();
  const navigate = useNavigate();
  const go = () => { setLang(lang); navigate(nextStep(onboarding, true) ?? '/home', { replace: true }); };
  return (
    <Screen title={t('uiLangTitle')} hint={t('uiLangHint')} footer={<Button onClick={go}>{t('uiContinue')}</Button>}>
      <Radio.Root value={lang} onValueChange={(v) => setLang(v as Lang)} aria-label={t('uiLangTitle')} className="flex flex-col gap-2">
        {LANGS.map((l) => (
          <Radio.Item key={l} value={l} className="flex min-h-12 items-center justify-between rounded-(--radius-base) border border-line bg-surface px-4 text-left text-lg data-[state=checked]:border-accent data-[state=checked]:bg-surface-2">
            <span>{LANG_NAMES[l]}</span>
            <Radio.Indicator aria-hidden className="text-accent">●</Radio.Indicator>
          </Radio.Item>
        ))}
      </Radio.Root>
    </Screen>
  );
}
