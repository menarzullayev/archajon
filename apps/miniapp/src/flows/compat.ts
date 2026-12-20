import { BOT_USERNAME } from '../config.ts';

/** `startapp=moslik_<uuid>` -> the test id (the API checks it again), or null for anything else. */
export function parseCompatParam(p: string | null | undefined): string | null {
  const m = /^moslik_([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i.exec(p ?? '');
  return m ? m[1]!.toLowerCase() : null;
}

/** the invite link: opens the Mini App straight at the test */
export const compatInviteUrl = (id: string): string => `https://t.me/${BOT_USERNAME}?startapp=moslik_${id}`;

/** the answer the screen sends next: the first question the person has not answered yet, or null when all ten are in */
export function nextPosition(answered: readonly { position: number }[], count = 10): number | null {
  const done = new Set(answered.map((a) => a.position));
  for (let p = 1; p <= count; p++) if (!done.has(p)) return p;
  return null;
}
