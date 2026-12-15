import { EventSchemas, type EventPayload, type EventTopic } from '@archajon/shared';
import type postgres from 'postgres';
import { pickLang, t } from '@archajon/shared';
import type { Sql } from './db.ts';

export const TREE_TOPICS = ['friends', 'sweetheart', 'family', 'colleagues', 'classmates', 'sport', 'team'] as const;
/** Team trees are a separate (later) feature; a personal tree may not use topic 'team'. */
export const PERSONAL_TOPICS = TREE_TOPICS.filter((t) => t !== 'team') as unknown as readonly [string, ...string[]];
/** every language the product speaks (the DB accepts any 2-3 letter code; core.languages lists these): one list, from the shared UI texts */
export { LANGS } from '@archajon/shared';

/** ARCHA.35: link = guessable and ranked, unlisted = guessable by link but never ranked, closed = no new guesses (and not ranked). */
export const VISIBILITIES = ['link', 'unlisted', 'closed'] as const;
export type Visibility = (typeof VISIBILITIES)[number];
/** The name a hidden guess is stored under (the typed name is never kept); readers get the label in THEIR language instead. */
export const HIDDEN_NAME = 'Anonim';
/** The label a reader sees for a hidden name, in the reader's language. */
export async function anonLabel(sql: Sql, userId: number): Promise<string> {
  const [u] = await sql<{ language_code: string }[]>`select language_code from core.users where id = ${userId}`;
  return t(pickLang(u?.language_code), 'uiAnonName');
}

export const QUESTIONS_PER_TREE = 10;
export const MAX_CUSTOM_QUESTIONS = 3;

/** Tree level by number of DISTINCT guessers (guesses are unique per (tree, guesser)). */
export const LEVEL_THRESHOLDS = { silver: 3, gold: 10, diamond: 25 } as const;
export function levelFor(guessers: number): 'plain' | 'silver' | 'gold' | 'diamond' {
  if (guessers >= LEVEL_THRESHOLDS.diamond) return 'diamond';
  if (guessers >= LEVEL_THRESHOLDS.gold) return 'gold';
  if (guessers >= LEVEL_THRESHOLDS.silver) return 'silver';
  return 'plain';
}

export const MAX_LIST_LIMIT = 50;
export const MAX_ORNAMENTS_IN_TREE_VIEW = 100;

/** Writes an outbox event in the caller's transaction; payload is validated against the shared contract. */
export async function emit<T extends EventTopic>(tx: postgres.TransactionSql, topic: T, payload: EventPayload<T>): Promise<void> {
  const checked = EventSchemas[topic].parse(payload);
  await tx`insert into core.outbox(topic, payload) values (${topic}, ${tx.json(checked as never)})`;
}
