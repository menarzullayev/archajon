import { MusicNotes } from '@phosphor-icons/react';
import { Radio } from './Radio.tsx';
import { ChoiceRow } from './Option.tsx';
import { Button } from './Button.tsx';
import { audio, sfx, useMusicStatus, useMusicVolume, useSfxVolume, useTrack } from '../audio/index.tsx';
import { TRACKS, type Track } from '../audio/audio.ts';
import type { Key } from '@archajon/shared/i18n/lazy';
import { useI18n } from '../i18n/index.tsx';
import { haptic } from '../telegram/index.ts';

const TRACK_KEYS: Record<Track, Key> = { 'winter-night': 'uiTrackWinterNight', bells: 'uiTrackBells', 'music-box': 'uiTrackMusicBox', festive: 'uiTrackFestive' };

/** A plain range slider (0-100 %), used for the music and the effects. */
export function VolumeSlider({ name, label, value, onChange }: { name: string; label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="flex min-h-14 items-center gap-3 rounded-(--radius-base) bg-surface px-4">
      <span className="shrink-0 text-sm font-semibold">{label}</span>
      <input type="range" data-name={name} min={0} max={100} step={5} value={Math.round(value * 100)} aria-label={label}
        onChange={(e) => onChange(Number(e.target.value) / 100)} className="min-w-0 flex-1 accent-accent" />
      <span className="w-10 shrink-0 text-end text-sm tabular-nums text-muted">{Math.round(value * 100)}%</span>
    </label>
  );
}

/**
 * The tune list and the volumes, one shared state with the home sheet and the settings (owner decision 103).
 * The status line says "playing" only when the tune really plays; an error says so with the retry hint.
 */
export function MusicPanel({ prefix }: { prefix: 'hud' | 'sound' }) {
  const { t } = useI18n();
  const track = useTrack();
  const status = useMusicStatus();
  const musicVol = useMusicVolume();
  const sfxVol = useSfxVolume();
  return (
    <>
      <Radio.Root value={status === 'off' ? '' : track} onValueChange={(v) => { audio.setTrack(v as Track); haptic.select(); }} aria-label={t('uiMusicTune')} className="flex flex-col gap-2">
        {TRACKS.map((k) => <ChoiceRow key={k} name={`${prefix}.track-${k}`} value={k} compact leading={<MusicNotes size={22} aria-hidden className="text-accent-text" />}>{t(TRACK_KEYS[k])}</ChoiceRow>)}
      </Radio.Root>
      <VolumeSlider name={`${prefix}.music-volume`} label={t('uiMusicVolume')} value={musicVol} onChange={(v) => audio.setVolume(v)} />
      <VolumeSlider name={`${prefix}.sfx-volume`} label={t('uiSfxVolume')} value={sfxVol} onChange={(v) => sfx.setVolume(v)} />
      {status === 'playing' && <p data-name={`${prefix}.music-status`} className="m-0 px-1 text-sm text-muted">{t('uiMusicPlaying')}</p>}
      {status === 'error' && <p role="alert" data-name={`${prefix}.music-error`} className="m-0 px-1 text-sm font-semibold text-danger">{t('uiMusicError')}</p>}
    </>
  );
}

/** Shown on the home screen only while the browser refuses the sound: one tap starts the music (owner decision 103). */
export function MusicChip() {
  const { t } = useI18n();
  if (useMusicStatus() !== 'blocked') return null;
  return (
    // bottom set inline: the arbitrary env() class was dropped by the build, so the chip sat below the screen on phones
    <div className="pointer-events-none fixed inset-x-0 z-40 flex justify-center" style={{ bottom: 'calc(env(safe-area-inset-bottom) + 12px)' }}>
      <Button name="shell.music-chip" variant="ghost" className="glass-chip pointer-events-auto !text-accent-text" onClick={() => audio.enable()}>{t('uiMusicEnable')}</Button>
    </div>
  );
}
