// ARCHA.61: the greeting card made inside the bot chat. One definition for the bot, the API and the worker.
import { CARD_DESIGN_STARS } from './prices.js';

/** Who the card is for. The wishes (card-wishes.ts) are written per kind. */
export const CARD_KINDS = ['friend', 'mother', 'father', 'teacher', 'colleague', 'beloved', 'family'] as const;
export type CardKind = (typeof CARD_KINDS)[number];

/** Six free designs and six premium ones. ARCHA.64 K4: ONE purchase opens every premium design: CARD_ALL_POINTS points (ledger item `all_card_designs`, which Pro includes) or CARD_DESIGN_STARS Stars (item CARD_ALL_ITEM). The pictures live in apps/video/public/designs/<id>.jpg. */
export const CARD_DESIGNS = [
  { id: 'classic', premium: false }, { id: 'night', premium: false }, { id: 'snowfall', premium: false },
  { id: 'lights', premium: false }, { id: 'gifts', premium: false }, { id: 'registan', premium: false },
  { id: 'gold', premium: true }, { id: 'atlas', premium: true }, { id: 'diamond', premium: true },
  { id: 'neon', premium: true }, { id: 'aurora', premium: true }, { id: 'suzani', premium: true },
] as const;
export type CardDesign = (typeof CARD_DESIGNS)[number]['id'];
export const CARD_DESIGN_IDS = CARD_DESIGNS.map((d) => d.id) as unknown as readonly [CardDesign, ...CardDesign[]];
export const isPremiumDesign = (id: string): boolean => CARD_DESIGNS.some((d) => d.id === id && d.premium);
/** The ledger item of ONE premium design: sold for Stars before ARCHA.64 (gold, atlas), still honoured for the people who paid. */
export const designItem = (id: CardDesign): string => `card_design_${id}`;
/** The Stars item (and the entitlement it grants) that opens every premium design; the points route is the ledger item `all_card_designs`. */
export const CARD_ALL_ITEM = 'card_design_all';
export const CARD_ALL_POINTS_ITEM = 'all_card_designs';
/** Which premium designs a person may use, from the ids of their entitlements: all of them with the pack (points, Stars or Pro), else the single ones bought earlier. */
export function ownedPremiumDesigns(itemIds: Iterable<string>): CardDesign[] {
  const have = new Set(itemIds);
  const all = have.has(CARD_ALL_ITEM) || have.has(CARD_ALL_POINTS_ITEM);
  return CARD_DESIGN_IDS.filter((d) => isPremiumDesign(d) && (all || have.has(designItem(d))));
}
export { CARD_DESIGN_STARS };

/** Lettering styles: how the name and the wish are written. */
export const CARD_STYLES = ['classic', 'script', 'bold'] as const;
export type CardStyle = (typeof CARD_STYLES)[number];

/** The picture is 2:3; the name is cut at this many characters so it fits one line. */
export const CARD_NAME_MAX = 24;
export const CARD_WISH_MAX = 300;
/** The wish a person writes themselves (ARCHA.64 K2) is shorter than the ready-made ones. */
export const CARD_OWN_WISH_MAX = 200;
export const CARD_SIGN_NAME_MAX = 24;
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

const WORD_CHARS = /[^\p{L}\p{M}\p{N} '’ʻ‘`-]/gu;
/** ARCHA.64 K1: the sign-off name from a Telegram first name: letters, marks, digits, spaces, apostrophes and hyphens only, at most CARD_SIGN_NAME_MAX characters. null when nothing usable is left. */
export function cardSignName(raw: string | undefined | null): string | null {
  const t = (raw ?? '').normalize('NFC').replace(WORD_CHARS, ' ').replace(/\s+/g, ' ').trim();
  const cut = [...t].slice(0, CARD_SIGN_NAME_MAX).join('').trim();
  return /^[\p{L}]/u.test(cut) ? cut : null;
}
/** The whole sign-off line as drawn ("Hurmat bilan, Ali"): letters, marks, digits, space, commas (Latin and Arabic), apostrophes, hyphen; no dots, slashes, colons, @. */
export const CARD_SIGN_LINE = /^[\p{L}][\p{L}\p{M}\p{N} ,،'’ʻ‘`-]{0,62}$/u;

const LINK = /@|＠|https?:|www\.|\/\/|\b(?:t|telegram|wa)\.me\b|[\p{L}\p{N}-]+\.(?:com|net|org|ru|uz|io|me|ly|info|tj|kz|tr|by|ua|app|dev|xyz|top|cc|co|biz|su|site|online|link|click|ai|gg|tv|to|bot)(?![\p{L}\p{N}])/iu;
/** A link or @username in a text that must never reach a picture. */
export const cardWishHasLink = (s: string): boolean => LINK.test(s);
export type CardOwnWish = { ok: true; wish: string } | { ok: false; reason: 'empty' | 'long' | 'link' };
/** ARCHA.64 K2: the card wish typed by the person. One paragraph, no links and no @username (they never reach the picture). The blocklist (core.text_blocked) is checked by the API. */
export function cardOwnWish(raw: string): CardOwnWish {
  const wish = raw.normalize('NFC').replace(/[\p{C}\s]+/gu, ' ').trim();
  if (!wish) return { ok: false, reason: 'empty' };
  if ([...wish].length > CARD_OWN_WISH_MAX) return { ok: false, reason: 'long' };
  if (LINK.test(wish)) return { ok: false, reason: 'link' };
  return { ok: true, wish };
}

/** ARCHA.64 K7: the AI portrait made from a selfie. Four styles with sample pictures, or the person's own words. */
export const PORTRAIT_STYLES = ['cartoon', 'anime', 'oil', 'festive'] as const;
export type PortraitStyle = (typeof PORTRAIT_STYLES)[number];
export const PORTRAIT_CUSTOM_MAX = 200;
const PORTRAIT_BASE = 'Create a portrait of the person in the attached selfie. Keep the face clearly recognisable (same face, age and skin tone), friendly and respectful, head and shoulders, square composition, no text and no watermark. Style: ';
const PORTRAIT_STYLE_TEXT: Record<PortraitStyle, string> = {
  cartoon: '3D animated movie look, soft Pixar-like rendering, warm lighting, a cosy red scarf and a snowy New Year background with golden lights.',
  anime: 'anime illustration, clean line art and cel shading, sparkling eyes, a winter coat, falling snowflakes and lanterns at night.',
  oil: 'classic oil painting, rich brushstrokes, Renaissance lighting, deep teal and gold tones, a fur-trimmed winter outfit, an ornate golden frame feeling.',
  festive: 'festive New Year flat vector illustration in rounded shapes, dark teal-green background with golden stars and sparkles, snow-white details and a glowing fir tree.',
};
/** The prompt the image model gets: a fixed style, or the person's own words after a fixed safe frame. Always <= 500 characters (the job limit). */
export function portraitPrompt(style: PortraitStyle | 'custom', custom?: string): string {
  if (style === 'custom') return `${PORTRAIT_BASE}${(custom ?? '').trim()}`.slice(0, 500);
  return `${PORTRAIT_BASE}${PORTRAIT_STYLE_TEXT[style]}`;
}
/** The stored selfie of one person: `sf-<userId>-<uuid>.jpg|png` inside MEDIA_DIR/inputs. The API makes the name, never the client. */
export const selfieRef = (userId: number, uuid: string, ext: 'jpg' | 'png'): string => `sf-${userId}-${uuid}.${ext}`;
export const SELFIE_REF = /^sf-([1-9][0-9]{0,14})-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(jpg|png)$/;
export const SELFIE_MAX_BYTES = 3_000_000;
