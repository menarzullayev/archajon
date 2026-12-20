import { useEffect } from 'react';
import { bindBackButton } from './index.ts';

/** Screens that bind their own back action right now. The Shell falls back to the route's parent only when none does (decision 88). */
let screenBacks = 0;
export const screenOwnsBack = () => screenBacks > 0;

export function useBackButton(onBack: (() => void) | null) {
  useEffect(() => {
    if (!onBack) return undefined;
    screenBacks++;
    const off = bindBackButton(onBack);
    return () => { screenBacks--; off(); };
  }, [onBack]);
}
