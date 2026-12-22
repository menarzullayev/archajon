import { store } from '../state/storage.ts';

/** Idea 53: the person's text size, stored on this device. "large" raises the root font size: every rem-based text and spacing grows with it. */
export const TEXT_SIZE_KEY = 'archajon.text-size';
export type TextSize = 'normal' | 'large';
export const readTextSize = (stored: string | null = store.get(TEXT_SIZE_KEY)): TextSize => (stored === 'large' ? 'large' : 'normal');
export function applyTextSize(size: TextSize = readTextSize(), root: HTMLElement = document.documentElement): void {
  if (size === 'large') root.dataset.textSize = 'large'; else delete root.dataset.textSize;
}
export function setTextSize(size: TextSize): void {
  if (size === 'large') store.set(TEXT_SIZE_KEY, 'large'); else store.del(TEXT_SIZE_KEY);
  applyTextSize(size);
}
