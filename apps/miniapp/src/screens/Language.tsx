import * as Radio from '@radix-ui/react-radio-group';
import { useNavigate } from 'react-router';
import { audio } from '../audio/index.tsx';
import { useBoot } from '../boot.tsx';
import { useI18n } from '../i18n/index.tsx';
import { LANG_NAMES, LANGS, type Lang } from '../i18n/translate.ts';
import { nextStep, useOnboarding } from '../state/onboarding.ts';
import { Button } from '../ui/Button.tsx';
import { ChoiceRow } from '../ui/Option.tsx';
import { Screen } from '../ui/Screen.tsx';

export function Language() {
  const { t, lang, setLang } = useI18n();
  const { launch } = useBoot();
  const onboarding = useOnboarding();
  const navigate = useNavigate();
  // the Telegram app language gets a badge only; the choice itself stays with the person
  const telegramLang = LANGS.find((l) => l === launch.language?.split('-')[0]?.toLowerCase());
  const go = (silent = false) => { if (silent) audio.setMuted(true); setLang(lang); navigate(nextStep(onboarding, true) ?? '/home', { replace: true }); };
  return (
    <Screen title={t('uiLangTitle')} hint={t('uiLangHint')} footer={<><Button variant="accent" onClick={() => go()}>{t('uiContinue')}</Button><Button variant="text" onClick={() => go(true)}>{t('uiContinueSilent')}</Button></>}>
      <Radio.Root value={lang} onValueChange={(v) => setLang(v as Lang)} aria-label={t('uiLangTitle')} className="flex flex-col gap-2">
        {LANGS.map((l) => (
          <ChoiceRow key={l} value={l} leading={<span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold uppercase text-primary-ink">{l}</span>}
            badge={l === telegramLang ? <span className="rounded-full border border-accent px-2 py-0.5 text-xs font-semibold text-accent-text">{t('uiTelegramLang')}</span> : undefined}>{LANG_NAMES[l]}</ChoiceRow>
        ))}
      </Radio.Root>
    </Screen>
  );
}
