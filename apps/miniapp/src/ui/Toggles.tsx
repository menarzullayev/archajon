import * as Switch from '@radix-ui/react-switch';
import { audio, useMuted } from '../audio/index.tsx';
import { useI18n } from '../i18n/index.tsx';
import { haptic } from '../telegram/index.ts';
import { Icon } from './icons.tsx';

export { pickScheme, type Scheme } from './scheme.ts';

/** Always visible mute toggle (ARCHA.34): a switch, checked = sound on. */
export function MuteToggle() {
  const muted = useMuted();
  const { t } = useI18n();
  return (
    <Switch.Root
      data-name="shell.mute-switch"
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
