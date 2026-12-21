import { randomUUID } from 'node:crypto';
import { decryptField, encryptField, type KeyRing } from '@archajon/shared';
import type { Sql } from './db.ts';
import { authorHashOf, guess, members, roundState } from './anon-guess.ts';

export const SECRET_MIN_CHARS = 3;
export const SECRET_MAX_CHARS = 300;
export const SECRETS_PER_DAY = 10;

/**
 * Anonymous group secrets (core.anon_secrets). The author is never stored: only HMAC(pepper, chat, user), so the same person
 * can be rate-limited inside one chat without the table revealing who wrote what. The text is AES-GCM ciphertext bound to the
 * row id. No HTTP route uses this yet: who may read a group's secrets needs the bot's group-membership check first.
 */
export function pgSecrets(sql: Sql, ring: KeyRing, pepper: string) {
  if (pepper.length < 32) throw new Error('ANON_PEPPER must be at least 32 characters');
  const authorHash = (chatId: number, userId: number) => authorHashOf(pepper, chatId, userId);
  const aad = (id: string) => `core.anon_secrets:${id}`;
  return {
    /** Kim bu? (B2): the members, the guess of one person, and the round state of a list of secrets (the pepper stays in here). */
    members: (chatId: number) => members(sql, chatId),
    guess: (chatId: number, secretId: string, guesser: number, guessed: number) => guess(sql, pepper, chatId, secretId, guesser, guessed),
    round: (chatId: number, viewer: number, ids: string[]) => roundState(sql, pepper, chatId, viewer, ids),
    /** Returns the new secret id, or null when this author already posted SECRETS_PER_DAY secrets in this chat in the last 24 hours. */
    async create(chatId: number, userId: number, body: string): Promise<string | null> {
      if (body.length < SECRET_MIN_CHARS || body.length > SECRET_MAX_CHARS) throw new Error('secret length out of range');
      const hash = authorHash(chatId, userId);
      const id = randomUUID();
      const { enc, keyId } = encryptField(ring, body, aad(id));
      return sql.begin(async (tx) => {
        await tx`select pg_advisory_xact_lock(hashtextextended(${hash}, 7))`;   // two simultaneous posts cannot both slip under the limit
        const [n] = await tx<{ n: number }[]>`select count(*)::int as n from core.anon_secrets where chat_id = ${chatId} and author_hash = ${hash} and created_at > now() - interval '24 hours'`;
        if (n!.n >= SECRETS_PER_DAY) return null;
        await tx`insert into core.anon_secrets(id, chat_id, author_hash, body_enc, key_id) values (${id}, ${chatId}, ${hash}, ${enc}, ${keyId})`;
        return id;
      });
    },
    /** Open (not hidden/removed) secrets of a chat, newest first, decrypted. Never includes the author hash. */
    async listOpen(chatId: number, limit = 50): Promise<{ id: string; body: string; createdAt: Date }[]> {
      const rows = await sql<{ id: string; body: string | null; body_enc: Buffer | null; key_id: number | null; created_at: Date }[]>`
        select id, body, body_enc, key_id, created_at from core.anon_secrets where chat_id = ${chatId} and state = 'open' order by created_at desc, id limit ${limit}`;
      return rows.map((r) => ({ id: r.id, createdAt: r.created_at, body: r.body_enc && r.key_id ? decryptField(ring, r.body_enc, r.key_id, aad(r.id)) : (r.body ?? '') }));
    },
  };
}
