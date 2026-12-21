// Qurilmalar (owner decision, overnight B4 item 5): the client platform of a sign-in. initData does not say which app the person uses, so this reads the
// User-Agent of the request (best effort: anything not recognised is "other"; a plain browser is "web").
export const PLATFORMS = ['ios', 'android', 'tdesktop', 'macos', 'web', 'other'] as const;
export type Platform = (typeof PLATFORMS)[number];

export function platformOf(userAgent: string | undefined | null): Platform {
  const ua = userAgent ?? '';
  if (/Telegram Desktop|Tdesktop/i.test(ua)) return 'tdesktop';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  if (/Macintosh|Mac OS X/i.test(ua) && /Telegram/i.test(ua)) return 'macos';
  if (/Telegram/i.test(ua)) return 'other';
  if (/Mozilla/i.test(ua)) return 'web';
  return 'other';
}
