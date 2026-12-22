import { CARD_WISHES, fillNamed, type CardKind, type GreetingLook, type Lang } from '@archajon/shared';
import { t } from './i18n.js';
import type { Button } from './ports.js';
import type { LinkGreeting } from './ports.js';

/**
 * Greetings (ideas 16-18 of 2026-12-21): a greeting for a recipient type. The kind comes first, then the envelope's name (pre-filled by
 * the kind, editable), then one of three ready texts or the sender's own, then "now" or the New Year. The texts are the existing card wishes
 * of the matching kind (already translated), so the greeting adds no new wording of its own.
 */
export const GREETING_KINDS = ['mother', 'father', 'sweetheart', 'friend', 'teacher', 'other'] as const;
export type GreetingKindId = (typeof GREETING_KINDS)[number];

/** The card wish list that a greeting kind reads its three ready texts from. */
const WISH_KIND: Record<GreetingKindId, CardKind> = { mother: 'mother', father: 'father', sweetheart: 'beloved', friend: 'friend', teacher: 'teacher', other: 'family' };

export const isGreetingKind = (v: string): v is GreetingKindId => (GREETING_KINDS as readonly string[]).includes(v);

/** Three ready texts of a kind: the first three of its list (the same ones every time, so the choice is stable). */
export function readyTexts(l: Lang, kind: GreetingKindId): string[] {
  return CARD_WISHES[l][WISH_KIND[kind]].slice(0, 3);
}

/** The name the envelope starts with for a kind (the person can change it). */
export const defaultName = (l: Lang, kind: GreetingKindId): string => t(l, `grName_${kind}`);

/** The "when" line of the reading: what the recipient will see. */
export const whenLine = (l: Lang, opensNow: boolean): string => t(l, opensNow ? 'grLineNow' : 'grLineNy');

/** Buttons of the kind screen: two per row, then "back". */
export function kindButtons(l: Lang): Button[][] {
  const btns: Button[] = GREETING_KINDS.map((k) => ({ text: t(l, `grKind_${k}`), callbackData: `tb:n:${k}` }));
  const rows: Button[][] = [];
  for (let i = 0; i < btns.length; i += 2) rows.push(btns.slice(i, i + 2));
  return rows;
}

/** The three texts as one message, numbered; the buttons pick one of them. */
export function textsView(l: Lang, kind: GreetingKindId): { text: string; buttons: Button[][] } {
  const texts = readyTexts(l, kind);
  return {
    text: `${t(l, 'grTextAsk')}\n\n${texts.map((x, i) => `${i + 1}. ${x}`).join('\n\n')}`,
    buttons: [
      texts.map((_, i) => ({ text: String(i + 1), callbackData: `tb:x:${kind}:${i}` })),
      [{ text: t(l, 'grTextOwn'), callbackData: `tb:own:${kind}` }],
    ],
  };
}

/** The envelope as the recipient sees it before it opens: the name, the sender, the date of the opening (or "now"). */
export function envelopeText(l: Lang, o: { name: string; sender: string }): string {
  return fillNamed(t(l, 'grEnvelope'), { name: o.name, sender: o.sender });
}

/** A greeting being made, in one place for the create step. */
export function greetingOf(kind: GreetingKindId, name: string, opensNow: boolean, look?: GreetingLook): LinkGreeting {
  return look ? { kind, name, opensNow, look } : { kind, name, opensNow };
}
