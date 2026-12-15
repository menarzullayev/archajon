import * as Radio from '@radix-ui/react-radio-group';
import * as Switch from '@radix-ui/react-switch';
import { useEffect, useState } from 'react';
import { audio, useMuted } from '../audio/index.tsx';
import { LANG_NAMES, LANGS, type Lang } from '../i18n/translate.ts';
import { useI18n } from '../i18n/index.tsx';
import { store } from '../state/storage.ts';
import { haptic } from '../telegram/index.ts';
import { IconButton } from './Button.tsx';
import { Icon } from './icons.tsx';
import { ChoiceRow } from './Option.tsx';
import { Sheet } from './Sheet.tsx';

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
      className="press flex h-12 w-12 items-center justify-center rounded-full bg-surface text-ink"
    >
      <Icon name={muted ? 'volumeOff' : 'volume'} />
    </Switch.Root>
  );
}

/** Pill showing the current language (globe + code); opens a sheet with all seven. */
export function LanguageSwitcher() {
  const { lang, setLang, t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-label={`${t('uiLanguage')}: ${lang.toUpperCase()}`} aria-haspopup="dialog" onClick={() => { haptic.select(); setOpen(true); }} className="press flex h-12 items-center gap-2 rounded-full bg-surface px-4 text-sm font-bold uppercase tracking-wide">
        <Icon name="globe" size={20} className="text-accent-text" />{lang}
      </button>
      <Sheet open={open} onOpenChange={setOpen} title={t('uiLanguage')}>
        <Radio.Root value={lang} onValueChange={(v) => { setLang(v as Lang); haptic.select(); setOpen(false); }} aria-label={t('uiLanguage')} className="flex flex-col gap-2">
          {LANGS.map((l) => (
            <ChoiceRow key={l} value={l} leading={<span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold uppercase text-primary-ink">{l}</span>}>{LANG_NAMES[l]}</ChoiceRow>
          ))}
        </Radio.Root>
      </Sheet>
    </>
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
  return <IconButton icon={scheme === 'dark' ? 'moon' : 'sun'} label={t('uiThemeToggle')} onClick={() => { const n = scheme === 'dark' ? 'light' : 'dark'; store.set(THEME_KEY, n); setScheme(n); }} />;
}
