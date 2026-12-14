import { PACK_EMOJI } from './emoji-data.js';

/** Unicode emoji (without U+FE0F) -> custom_emoji_id of the pack `archajon_emoji`. */
export const EMOJI_IDS: ReadonlyMap<string, string> = new Map(PACK_EMOJI);

export interface CustomEmojiEntity { type: 'custom_emoji'; offset: number; length: number; custom_emoji_id: string }

const VS16 = '️';
const strip = (s: string) => s.replaceAll(VS16, '');
// Longest keys first; an optional U+FE0F after the match is swallowed so the entity covers the whole visible emoji.
const RE = new RegExp(`(?:${[...EMOJI_IDS.keys()].sort((a, b) => b.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})${VS16}?`, 'g');

/**
 * `custom_emoji` entities for every pack emoji in `text`. offset/length are UTF-16 units (what JS string indexes use),
 * so surrogate pairs count as 2 and a trailing U+FE0F as 1. Plain-text messages only: they carry no other entities,
 * so nothing can overlap (the bot never sets parse_mode).
 */
export function customEmojiEntities(text: string): CustomEmojiEntity[] {
  return [...text.matchAll(RE)].map((m) => ({
    type: 'custom_emoji' as const, offset: m.index, length: m[0].length, custom_emoji_id: EMOJI_IDS.get(strip(m[0]))!,
  }));
}

/** Custom emoji id of a button label that starts with a pack emoji, and the label without it (and without the space after it). */
export function splitLeadingEmoji(label: string): { id: string; rest: string } | null {
  const m = customEmojiEntities(label)[0];
  if (!m || m.offset !== 0) return null;
  const rest = label.slice(m.length).trimStart();
  // Telegram refuses an empty button text: keep the Unicode emoji as the label in that case.
  return rest ? { id: m.custom_emoji_id, rest } : null;
}
