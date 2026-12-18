import { mainButton, secondaryButton } from '@telegram-apps/sdk';
import { store } from '../state/storage.ts';

/** The person's choice (Settings): the primary action of a flow sits in Telegram's own bottom button instead of ours. Off by default. */
export const NATIVE_BUTTON_KEY = 'archajon.nativeButton';
export const nativeButtonChosen = (): boolean => store.get(NATIVE_BUTTON_KEY) === '1';
export const setNativeButtonChosen = (on: boolean): void => { if (on) store.set(NATIVE_BUTTON_KEY, '1'); else store.del(NATIVE_BUTTON_KEY); };

export interface BottomAction { label: string; onClick: () => void; disabled?: boolean; busy?: boolean }

/** True inside a Telegram client that has the bottom button (older clients and a plain browser: false, the screen then keeps its own button). */
export function nativeButtonAvailable(): boolean {
  try { return mainButton.setParams.isAvailable(); } catch { return false; }
}

const css = (name: string, fallback: `#${string}`): `#${string}` => {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return /^#[0-9a-f]{6}$/i.test(v) ? (v as `#${string}`) : fallback;
};

/** Shows `primary` (and `secondary`, where the client has it) in Telegram's bottom bar in our gold; returns the cleanup that hides them again. */
export function bindBottomButtons(primary: BottomAction, secondary?: BottomAction): () => void {
  const offs: (() => void)[] = [];
  const bg = css('--c-accent', '#FDBB41');
  const ink = css('--c-accent-contrast', '#012727');
  try {
    if (mainButton.mount.isAvailable()) mainButton.mount();
    mainButton.setParams({ text: primary.label, isVisible: true, isEnabled: !primary.disabled && !primary.busy, isLoaderVisible: !!primary.busy, backgroundColor: bg, textColor: ink });
    if (mainButton.onClick.isAvailable()) offs.push(mainButton.onClick(primary.onClick));
    offs.push(() => { try { mainButton.setParams({ isVisible: false, isLoaderVisible: false }); } catch { /* gone with the page */ } });
  } catch { /* not inside Telegram */ }
  try {
    if (secondary && secondaryButton.setParams.isAvailable()) {
      if (secondaryButton.mount.isAvailable()) secondaryButton.mount();
      secondaryButton.setParams({ text: secondary.label, isVisible: true, isEnabled: !secondary.disabled, position: 'top', backgroundColor: css('--c-surface-2', '#0B3B3A'), textColor: css('--c-text', '#DBF2F3') });
      if (secondaryButton.onClick.isAvailable()) offs.push(secondaryButton.onClick(secondary.onClick));
      offs.push(() => { try { secondaryButton.setParams({ isVisible: false }); } catch { /* gone with the page */ } });
    }
  } catch { /* the client has no second button */ }
  return () => { for (const off of offs.reverse()) off(); };
}
