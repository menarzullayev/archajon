import { backButton, hapticFeedback, init, miniApp, retrieveLaunchParams, retrieveRawInitData, viewport } from '@telegram-apps/sdk';

export interface TelegramLaunch {
  /** The signed initData string, or null outside Telegram. Never log it. */
  initData: string | null;
  startParam: string | null;
  /** Telegram's own colour scheme, from the launch theme params. */
  scheme: 'dark' | 'light' | null;
  /** The user's Telegram app language (user.language_code). A hint only: the app never switches language by itself. */
  language: string | null;
}

/** Telegram's language code from the signed initData `user` field; null when absent or unreadable. */
export function telegramLanguage(initData: string | null): string | null {
  try { return (JSON.parse(new URLSearchParams(initData ?? '').get('user') ?? 'null') as { language_code?: string } | null)?.language_code ?? null; } catch { return null; }
}

/** Relative luminance of a #rrggbb colour: below 0.5 counts as dark. */
export function schemeFromBg(hex: string | undefined): 'dark' | 'light' | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? '');
  if (!m) return null;
  const n = parseInt(m[1]!, 16);
  const lum = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  return lum < 0.5 ? 'dark' : 'light';
}

/** Reads the launch parameters; every SDK call is guarded because the app also opens in a plain browser. */
export function initTelegram(): TelegramLaunch {
  let initData: string | null = null;
  let scheme: TelegramLaunch['scheme'] = null;
  try { init(); } catch { /* not inside Telegram */ }
  try { initData = retrieveRawInitData() ?? null; } catch { /* no launch params */ }
  try { scheme = schemeFromBg(retrieveLaunchParams().tgWebAppThemeParams?.bg_color); } catch { /* no theme */ }
  const params = initData ? new URLSearchParams(initData) : null;
  return { initData, startParam: params?.get('start_param') ?? null, scheme, language: telegramLanguage(initData) };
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
  } catch { /* older client or plain browser: env(safe-area-inset-*) still applies */ }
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
