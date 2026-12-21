import { backButton, hapticFeedback, init, miniApp, retrieveRawInitData, viewport } from '@telegram-apps/sdk';
import { store } from '../state/storage.ts';

export interface TelegramLaunch {
  /** The signed initData string, or null outside Telegram. Never log it. */
  initData: string | null;
  startParam: string | null;
  /** The user's Telegram app language (user.language_code). A hint only: the app never switches language by itself. */
  language: string | null;
}

/** Telegram's language code from the signed initData `user` field; null when absent or unreadable. */
export function telegramLanguage(initData: string | null): string | null {
  try { return (JSON.parse(new URLSearchParams(initData ?? '').get('user') ?? 'null') as { language_code?: string } | null)?.language_code ?? null; } catch { return null; }
}

/** The person's Telegram first name from the signed initData `user` field; null when absent or unreadable. */
export function telegramFirstName(initData: string | null): string | null {
  try { return (JSON.parse(new URLSearchParams(initData ?? '').get('user') ?? 'null') as { first_name?: string } | null)?.first_name?.trim() || null; } catch { return null; }
}

/** The person's Telegram photo (initData `user.photo_url`, a t.me address) for the profile button; null when absent or not https://t.me. */
export function telegramPhotoUrl(initData: string | null): string | null {
  try { const u = (JSON.parse(new URLSearchParams(initData ?? '').get('user') ?? 'null') as { photo_url?: string } | null)?.photo_url; return u && u.startsWith('https://t.me/') ? u : null; } catch { return null; }
}

/** Reads the launch parameters; every SDK call is guarded because the app also opens in a plain browser. */
export function initTelegram(): TelegramLaunch {
  let initData: string | null = null;
  try { init(); } catch { /* not inside Telegram */ }
  try { initData = retrieveRawInitData() ?? null; } catch { /* no launch params */ }
  const params = initData ? new URLSearchParams(initData) : null;
  return { initData, startParam: startParamOf(params, window.location.search), language: telegramLanguage(initData) };
}

/**
 * The launch parameter. A main-app link (t.me/<bot>?startapp=, t.me/<bot>/<app>?startapp=) puts it into initData as start_param;
 * a web_app button (the bot's inline keyboard) passes the same value as the page's ?startapp= and leaves start_param empty.
 * Both are read; each parser still validates the format, and the API checks what it needs.
 */
export function startParamOf(params: URLSearchParams | null, search: string): string | null {
  return params?.get('start_param') || new URLSearchParams(search).get('startapp') || null;
}

/** ARCHA.65: Telegram's header, background and bottom bar take the app background (tokens.css --c-bg), as the BotFather splash screen does. */
export const CHROME_COLORS = { dark: '#012727', light: '#F3FBFB' } as const;

type Setter = { (color: `#${string}`): void; isAvailable(): boolean };
type ChromeApi = { setHeaderColor: Setter; setBackgroundColor: Setter; setBottomBarColor: Setter };

export function paintChrome(theme: 'dark' | 'light', api: ChromeApi = miniApp as unknown as ChromeApi): void {
  const color = CHROME_COLORS[theme];
  for (const set of [api.setHeaderColor, api.setBackgroundColor, api.setBottomBarColor]) {
    try { if (set.isAvailable()) set(color); } catch { /* older client: Telegram keeps its theme colour */ }
  }
}

const currentTheme = (): 'dark' | 'light' => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');

/** Fills --tg-viewport-* (safe-area insets) and expands the app; a no-op outside Telegram. */
export async function mountViewport(): Promise<void> {
  try {
    if (miniApp.mountSync.isAvailable()) miniApp.mountSync();
    paintChrome(currentTheme());
    // the theme is switched in two places (Toggles, profile); following the attribute keeps the header in step with both
    new MutationObserver(() => paintChrome(currentTheme())).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    if (viewport.mount.isAvailable()) await viewport.mount();
    if (viewport.bindCssVars.isAvailable()) viewport.bindCssVars();
    if (viewport.expand.isAvailable()) viewport.expand();
    if (wish !== null) applyFullscreen(wish);   // a wish made before the viewport was mounted (the Shell asks as soon as boot is ready)
  } catch { /* older client or plain browser: env(safe-area-inset-*) still applies */ }
}

/** Full screen (Bot API 8.0): 'tree' = only on the Archa tab (default, 2026-12-19 first-screen work), 'all' = everywhere, 'off' = Telegram's usual sheet. Stored on this device. */
export type ScreenMode = 'tree' | 'all' | 'off';
const SCREEN_KEY = 'archajon.screen';
export const screenMode = (): ScreenMode => { const v = store.get(SCREEN_KEY); return v === 'all' || v === 'off' ? v : 'tree'; };
export const setScreenMode = (m: ScreenMode): void => store.set(SCREEN_KEY, m);
/** 'tree': the Archa tab, the making of the tree and the workshop (owner decisions 28, 30: no jump out of full screen on "make my tree" or the workshop). */
export const isTreeScene = (pathname: string): boolean => pathname === '/home' || pathname === '/create' || pathname === '/workshop';
export const wantsFullscreen = (mode: ScreenMode, pathname: string): boolean => mode === 'all' || (mode === 'tree' && isTreeScene(pathname));
export function fullscreenAvailable(): boolean {
  try { return viewport.requestFullscreen.isAvailable(); } catch { return false; }
}
/** Enters or leaves full screen when the client can; waits for a change already under way, then applies the latest wish. */
let wish: boolean | null = null;
export function applyFullscreen(on: boolean): void {
  wish = on;
  try {
    if (!viewport.isMounted()) return;   // mountViewport applies the latest wish once it is mounted
    const busy = viewport.changeFullscreenPromise();
    if (busy) { void busy.finally(() => { if (wish !== null) applyFullscreen(wish); }); return; }
    if (viewport.isFullscreen() === on) return;
    if (on) { if (viewport.requestFullscreen.isAvailable()) void viewport.requestFullscreen().catch(() => {}); }
    else if (viewport.exitFullscreen.isAvailable()) void viewport.exitFullscreen().catch(() => {});
  } catch { /* older client or plain browser */ }
}

/** True when this client draws Telegram's own back button (the app then draws none of its own). */
export function nativeBackAvailable(): boolean {
  try { return backButton.show.isAvailable(); } catch { return false; }
}

/** Shows Telegram's native back button while `onBack` is set; returns the cleanup. */
export function bindBackButton(onBack: (() => void) | null): () => void {
  try {
    if (!onBack) { if (backButton.hide.isAvailable()) backButton.hide(); return () => {}; }
    if (backButton.mount.isAvailable()) backButton.mount();
    if (backButton.show.isAvailable()) backButton.show();
    const off = backButton.onClick.isAvailable() ? backButton.onClick(onBack) : () => {};
    return () => { off(); if (backButton.hide.isAvailable()) backButton.hide(); };
  } catch { return () => {}; }
}

type Impact = 'light' | 'medium' | 'heavy' | 'rigid' | 'soft';
export const haptic = {
  impact(style: Impact = 'light') { try { if (hapticFeedback.impactOccurred.isAvailable()) hapticFeedback.impactOccurred(style); } catch { /* unsupported */ } },
  notify(type: 'success' | 'warning' | 'error') { try { if (hapticFeedback.notificationOccurred.isAvailable()) hapticFeedback.notificationOccurred(type); } catch { /* unsupported */ } },
  select() { try { if (hapticFeedback.selectionChanged.isAvailable()) hapticFeedback.selectionChanged(); } catch { /* unsupported */ } },
};

export function closeApp(): void {
  try { if (miniApp.close.isAvailable()) { miniApp.close(); return; } } catch { /* fall through */ }
  window.close();
}
