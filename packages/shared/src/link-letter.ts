/** Letters by link (migration 0046): the text rules shared by the API (authority) and the bot (friendly message before the person goes on). */
export const LINK_LETTER = { minChars: 10, maxChars: 500, ttlDays: 30, maxPending: 5 } as const;
export type LinkLetterProblem = 'TOO_SHORT' | 'TOO_LONG' | 'HAS_LINK';

// a scheme, www., t.me, tg://, or a bare host.tld (the common tlds + a few country codes) with a dot between letters/digits
const LINK = /(?:https?:\/\/|www\.|t\.me\/|tg:\/\/|telegram\.me\/)|(?:^|[\s(])[\p{L}\p{N}-]+\.(?:com|org|net|info|biz|io|me|app|link|xyz|site|online|co|ly|gl|uz|ru|kz|tj|tr|uk|de)(?:[/\s).,!?]|$)/iu;

/** The recipient types of a greeting (ideas 16-18): the envelope and the first text are chosen by type. */
export const GREETING_KINDS = ['mother', 'father', 'sweetheart', 'friend', 'teacher', 'other'] as const;
export type GreetingKind = (typeof GREETING_KINDS)[number];

export function linkLetterProblem(body: string): LinkLetterProblem | null {
  const text = body.trim();
  const n = [...text].length;
  if (n < LINK_LETTER.minChars) return 'TOO_SHORT';
  if (n > LINK_LETTER.maxChars) return 'TOO_LONG';
  return LINK.test(text) ? 'HAS_LINK' : null;
}
