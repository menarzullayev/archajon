import { useSyncExternalStore } from 'react';
import { AudioService, htmlPlayer } from './audio.ts';

export const audio = new AudioService({ player: htmlPlayer(`${import.meta.env.BASE_URL}audio/music/`) });
export const useMuted = () => useSyncExternalStore(audio.subscribe, audio.isMuted);
export const useTrack = () => useSyncExternalStore(audio.subscribe, audio.getTrack);
export { sfx, useSfxMuted } from './sfx.ts';
