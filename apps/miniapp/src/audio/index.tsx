import { useSyncExternalStore } from 'react';
import { AudioService, filePlayer, type Track } from './audio.ts';
import { synthPlayer } from './synth.ts';

export const audio = new AudioService({ player: filePlayer(`${import.meta.env.BASE_URL}audio/music/`, synthPlayer()) });
export const useMuted = () => useSyncExternalStore(audio.subscribe, audio.isMuted);
export const useTrack = () => useSyncExternalStore(audio.subscribe, audio.getTrack);
export const useMusicStatus = () => useSyncExternalStore(audio.subscribe, audio.getStatus);
export const useMusicVolume = () => useSyncExternalStore(audio.subscribe, audio.getVolume);
export type { Track };
export { sfx, useSfxMuted, useSfxVolume } from './sfx.ts';

// One automatic attempt on open; then the app pauses while Telegram is hidden and resumes on return (owner decision 103).
void audio.start();
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.hidden) audio.hidden(); else audio.visible(); });
const telegram = (globalThis as { Telegram?: { WebApp?: { onEvent?: (e: string, f: () => void) => void } } }).Telegram?.WebApp;
telegram?.onEvent?.('deactivated', () => audio.hidden());
telegram?.onEvent?.('activated', () => audio.visible());
