// ARCHA.61: the greeting card made inside the bot chat. One definition for the bot, the API and the worker.
import { CARD_DESIGN_STARS } from './prices.js';

/** Who the card is for. The wishes (card-wishes.ts) are written per kind. */
export const CARD_KINDS = ['friend', 'mother', 'father', 'teacher', 'colleague', 'beloved', 'family'] as const;
export type CardKind = (typeof CARD_KINDS)[number];

/** Six free designs and two premium ones (bought once for CARD_DESIGN_STARS, then unlimited). The pictures live in apps/video/public/designs/<id>.jpg. */
export const CARD_DESIGNS = [
  { id: 'classic', premium: false }, { id: 'night', premium: false }, { id: 'snowfall', premium: false },
  { id: 'lights', premium: false }, { id: 'gifts', premium: false }, { id: 'registan', premium: false },
  { id: 'gold', premium: true }, { id: 'atlas', premium: true },
] as const;
export type CardDesign = (typeof CARD_DESIGNS)[number]['id'];
export const CARD_DESIGN_IDS = CARD_DESIGNS.map((d) => d.id) as unknown as readonly [CardDesign, ...CardDesign[]];
export const isPremiumDesign = (id: string): boolean => CARD_DESIGNS.some((d) => d.id === id && d.premium);
/** The ledger item (and Stars invoice item) that owns a premium design. */
export const designItem = (id: CardDesign): string => `card_design_${id}`;
export { CARD_DESIGN_STARS };

/** Lettering styles: how the name and the wish are written. */
export const CARD_STYLES = ['classic', 'script', 'bold'] as const;
export type CardStyle = (typeof CARD_STYLES)[number];

/** The picture is 2:3; the name is cut at this many characters so it fits one line. */
export const CARD_NAME_MAX = 24;
export const CARD_WISH_MAX = 300;
/** The free AI wishes a person gets per day; the next ones cost POINT_COSTS.card_ai_wish. */
export const CARD_AI_FREE_PER_DAY = 3;
/** Shown in the picture corner and in the caption (the `src_card` source is counted by the API). */
export const CARD_MARK = '@archajon_game';
export const CARD_START_LINK = 'https://t.me/archajon_game?start=src_card';

/** Letters, marks, digits, space, apostrophes, hyphen; starts with a letter. No dots, slashes, colons, @: so no links or handles. */
const NAME = /^[\p{L}][\p{L}\p{M}\p{N} '’ʻ‘`-]*$/u;
export type CardName = { ok: true; name: string } | { ok: false; reason: 'empty' | 'long' | 'chars' };
/** The recipient's name as typed in the chat: plain text only. Same rule as services/worker/src/params.ts (the worker checks again). */
export function cardName(raw: string): CardName {
  const name = raw.normalize('NFC').replace(/[\p{C}\s]+/gu, ' ').trim();
  if (!name) return { ok: false, reason: 'empty' };
  if ([...name].length > CARD_NAME_MAX) return { ok: false, reason: 'long' };
  if (!NAME.test(name)) return { ok: false, reason: 'chars' };
  return { ok: true, name };
}
