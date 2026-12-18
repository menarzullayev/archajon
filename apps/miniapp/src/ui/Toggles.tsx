import * as Switch from '@radix-ui/react-switch';
import { useEffect } from 'react';
import { audio, useMuted } from '../audio/index.tsx';
import { useI18n } from '../i18n/index.tsx';
import { store } from '../state/storage.ts';
import { haptic } from '../telegram/index.ts';
import { Icon } from './icons.tsx';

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

const THEME_KEY = 'archajon.theme';
export type Scheme = 'dark' | 'light';
/** Stored choice, else dark: the night scene is the default look for everyone (owner decision 2026-12-19), whatever Telegram's own scheme is. */
export const pickScheme = (stored: string | null): Scheme => (stored === 'light' || stored === 'dark' ? stored : 'dark');

/** Applies the stored colour scheme (else dark) to <html>; the switch itself lives in Settings. `night`: the Archa tab is a night scene for everyone, so it is dark there whatever was chosen. */
export function useApplyScheme(night = false) {
  useEffect(() => { document.documentElement.dataset.theme = night ? 'dark' : pickScheme(store.get(THEME_KEY)); }, [night]);
}
