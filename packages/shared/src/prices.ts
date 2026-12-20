// Single source of truth for prices (ARCHA.12.1). Change here, nowhere else. Stars only for digital goods.
export const PRICES_VERSION = '2026-12-20.1';

/** Points packs sold for Telegram Stars. ~15% cheaper than the main competitor (their 5 pts = 22 Stars). */
export const POINT_PACKS = [
  { id: 'pack_5', points: 5, stars: 19 },
  { id: 'pack_10', points: 10, stars: 35 },
  { id: 'pack_25', points: 25, stars: 82 },
  { id: 'pack_50', points: 50, stars: 155 },
  { id: 'pack_100', points: 100, stars: 292 },
] as const;

/** What points buy. */
export const POINT_COSTS = {
  design: 2, // one tree design
  all_tree_designs: 5,
  all_card_designs: 3,
  retry: 2,
  video_greeting: 5, // the first one per user is free
  ai_image: 6,
  premium_3d_design: 8,
  letter_unlock: 3, // open one wish letter before it is due (ARCHA.19)
  card_ai_wish: 1, // ARCHA.61: an AI wish for a chat card, after the 3 free a day
  card_video: 2, // ARCHA.61: an animated chat card; the first one per user is free, Pro is unlimited
  letters_unlock_all: 10, // open every closed letter in the box at once (ARCHA.63 M9)
  ai_video: 35, // Veo costs ~$0.60-0.80 per clip: 35 points keeps a margin of about 50% (ARCHA.21)
} as const;
export type PointCostId = keyof typeof POINT_COSTS;

/** ARCHA.61: every premium card design is opened by one purchase: this many Telegram Stars (or POINT_COSTS.all_card_designs points), then the user's for good. */
export const CARD_DESIGN_STARS = 12;

/**
 * Small points packs that exist only for ONE action (ARCHA.64): the card flow asks for exactly these Stars when the person has no points. Same mechanism as POINT_PACKS (Stars buy points,
 * credited after the verified payment); they are not in the wallet list. `card_video_pack`: the full animation (2 points) for 8 Stars; `ai_portrait_pack`: one AI portrait (ai_image, 6 points) for 25 Stars.
 */
export const ACTION_PACKS = [{ id: 'card_video_pack', points: 2, stars: 8 }, { id: 'ai_portrait_pack', points: 6, stars: 25 }] as const;

/** Tree workshop looks (owner decisions 30, 31): one price for a regular look, one for a rare look, and one bundle that opens every look forever. */
export const LOOK_PRICES = {
  regular: { stars: 25, points: 6 },
  rare: { stars: 50, points: 12 },
  all: { stars: 149, points: 36 },
} as const;

/** Pro = real Telegram Stars subscription. Telegram only allows a 30-day period (2592000 s). */
/** D7: a user may ask for a refund of a points pack within this many days, only while the points are unused. */
export const REFUND_WINDOW_DAYS = 7;
export const PRO_SUBSCRIPTION = { id: 'pro', stars: 59, periodSeconds: 2_592_000 } as const;

/** ARCHA.62 B3: 30 days of Pro bought with points, one-off (not a subscription). It extends the Pro end date like a Stars period; refused while a Stars subscription is active. */
export const PRO_POINTS = { id: 'pro_30d', points: 60, periodSeconds: 2_592_000 } as const;

/** Points a user earns. Referral points are credited only for genuinely new users (anti-fraud lives in the ledger service). */
export const POINT_EARN = { referral: 1, signup_bonus: 0 } as const;

/** Prizes of both daily marathons (ARCHA.28 / ARCHA.62 B6): 1st, 2nd-3rd, 4th-10th, 11th-100th. core.marathon_reward in SQL pays the same; a worker test pins the two together. */
export const MARATHON_PRIZES = { first: 50, top3: 30, top10: 15, top100: 5 } as const;

export const SEND_POINTS_DAILY_LIMIT = 50;
export const MAX_POINTS_PER_PURCHASE = 100;

export function findPack(id: string) {
  return POINT_PACKS.find((p) => p.id === id);
}

/** Saving per point against the smallest pack, in whole percent (decision 73, the bot's pack buttons): 0 for the smallest pack or when a bigger pack is not cheaper. */
export function packSavings(packs: readonly { id: string; points: number; stars: number }[] = POINT_PACKS): { id: string; pct: number }[] {
  const base = packs[0]!.stars / packs[0]!.points;
  return packs.map((p) => ({ id: p.id, pct: Math.max(0, Math.round((1 - p.stars / p.points / base) * 100)) }));
}

/** ARCHA.63 M9: opening early for Telegram Stars (XTR) instead of points: one letter, or every closed letter in the box. */
export const LETTER_UNLOCK_STARS = { one: 15, all: 39 } as const;

/** ARCHA.63 M7: letters one person may write per local day (Pro: a higher total), and at most this many to one tree. */
export const LETTER_LIMITS = { daily: 20, proDaily: 50, perTree: 3 } as const;
/** ARCHA.63 M8: after the first letter, one random word of the body is shown every 3 days, 3 words at most; only words longer than 4 letters. */
export const LETTER_HINTS = { everyDays: 3, maxWords: 3, minLetters: 5 } as const;
