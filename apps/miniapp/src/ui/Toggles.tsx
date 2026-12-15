import * as Radio from '@radix-ui/react-radio-group';
import * as Switch from '@radix-ui/react-switch';
import { useEffect, useState } from 'react';
import { audio, useMuted } from '../audio/index.tsx';
import { LANGS, type Lang } from '../i18n/translate.ts';
import { useI18n } from '../i18n/index.tsx';
import { store } from '../state/storage.ts';
import { haptic } from '../telegram/index.ts';

/** Always visible mute toggle (ARCHA.34): a switch, checked = sound on. */
export function MuteToggle() {
  const muted = useMuted();
  const { t } = useI18n();
  return (
    <Switch.Root
      checked={!muted}
      onCheckedChange={() => { audio.unlock(); audio.toggle(); haptic.select(); }}
      aria-label={t(muted ? 'uiSoundOff' : 'uiSoundOn')}
      title={t(muted ? 'uiSoundOff' : 'uiSoundOn')}
      className="relative flex h-12 w-14 items-center justify-center rounded-(--radius-base) bg-surface-2 text-xl"
    >
      <span aria-hidden>{muted ? '🔇' : '🔊'}</span>
    </Switch.Root>
  );
}

/** Compact, always visible language switcher: five short codes in a radio group. */
export function LanguageSwitcher() {
  const { lang, setLang, t } = useI18n();
  return (
    <Radio.Root value={lang} onValueChange={(v) => { setLang(v as Lang); haptic.select(); }} aria-label={t('uiLanguage')} className="flex gap-1">
      {LANGS.map((l) => (
        <Radio.Item key={l} value={l} aria-label={l} className="min-h-12 min-w-11 rounded-(--radius-base) px-1 text-sm font-semibold uppercase text-muted data-[state=checked]:bg-primary data-[state=checked]:text-primary-ink">
          {l}
        </Radio.Item>
      ))}
    </Radio.Root>
  );
}

const THEME_KEY = 'archajon.theme';
export type Scheme = 'dark' | 'light';
/** Stored choice, else Telegram's scheme, else dark (the default, ARCHA.34). */
export const pickScheme = (stored: string | null, telegram: Scheme | null): Scheme => (stored === 'light' || stored === 'dark' ? stored : telegram ?? 'dark');

export function ThemeToggle({ telegramScheme }: { telegramScheme: Scheme | null }) {
  const { t } = useI18n();
  const [scheme, setScheme] = useState(() => pickScheme(store.get(THEME_KEY), telegramScheme));
  useEffect(() => { document.documentElement.dataset.theme = scheme; }, [scheme]);
  return (
    <button type="button" aria-label={t('uiThemeToggle')} title={t('uiThemeToggle')} className="h-12 w-12 rounded-(--radius-base) bg-surface-2 text-xl"
      onClick={() => { const n = scheme === 'dark' ? 'light' : 'dark'; store.set(THEME_KEY, n); setScheme(n); haptic.select(); }}>
      <span aria-hidden>{scheme === 'dark' ? '🌙' : '☀️'}</span>
    </button>
  );
}
