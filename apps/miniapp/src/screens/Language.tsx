import * as Radio from '@radix-ui/react-radio-group';
import { useNavigate } from 'react-router';
import { useI18n } from '../i18n/index.tsx';
import { LANG_NAMES, LANGS, type Lang } from '../i18n/translate.ts';
import { nextStep, useOnboarding } from '../state/onboarding.ts';
import { Button } from '../ui/Button.tsx';
import { ChoiceRow } from '../ui/Option.tsx';
import { Screen } from '../ui/Screen.tsx';

export function Language() {
  const { t, lang, setLang } = useI18n();
  const onboarding = useOnboarding();
  const navigate = useNavigate();
  const go = () => { setLang(lang); navigate(nextStep(onboarding, true) ?? '/home', { replace: true }); };
  return (
    <Screen title={t('uiLangTitle')} hint={t('uiLangHint')} footer={<Button variant="accent" onClick={go}>{t('uiContinue')}</Button>}>
      <Radio.Root value={lang} onValueChange={(v) => setLang(v as Lang)} aria-label={t('uiLangTitle')} className="flex flex-col gap-2">
        {LANGS.map((l) => (
          <ChoiceRow key={l} value={l} leading={<span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold uppercase text-primary-ink">{l}</span>}>{LANG_NAMES[l]}</ChoiceRow>
        ))}
      </Radio.Root>
    </Screen>
  );
}
