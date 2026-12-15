import { useSyncExternalStore } from 'react';
import { AudioService, htmlPlayer } from './audio.ts';

export const audio = new AudioService({ player: htmlPlayer(`${import.meta.env.BASE_URL}audio/theme.mp3`) });
export const useMuted = () => useSyncExternalStore(audio.subscribe, audio.isMuted);
