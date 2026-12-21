import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { QUESTIONS_PER_TREE, QUICK_QUESTIONS } from './domain.ts';

const PAD = 0xff;

/**
 * Guest result token (idea 31). A person who plays in the browser, with no sign-up, gets this token; it carries the answers, not the score.
 * The server stores nothing when it is issued. It is used once, at claim, by a connected person (core.guest_tokens_used keeps the hash).
 *
 * Layout (before base64url): tree uuid (16) | answers (one byte each, 0..3; a quick tree's 8 are padded with 0xff to 10) | expiry unix seconds (4, big endian) | nonce (6) | HMAC-SHA256 cut to 8.
 * Base64url, no prefix: it must fit the 64-character Telegram start parameter.
 */
export const GUEST_TOKEN_TTL_S = 24 * 3600;
const NONCE_BYTES = 6;
const MAC_BYTES = 8;
const BODY_BYTES = 16 + QUESTIONS_PER_TREE + 4 + NONCE_BYTES;
const TOKEN_LEN = Math.ceil(((BODY_BYTES + MAC_BYTES) * 8) / 6);
if (TOKEN_LEN > 64) throw new Error('guest token does not fit the 64-character start parameter');

export interface GuestClaim { treeId: string; answers: number[]; expiresAt: number; hash: Buffer }

const mac = (key: Buffer, body: Buffer): Buffer => createHmac('sha256', key).update(body).digest().subarray(0, MAC_BYTES);

/** Issues a token for one set of answers. Pure: nothing is written. */
export function signGuestToken(key: Buffer, treeId: string, answers: number[], nowS: number): string {
  const uuid = Buffer.from(treeId.replace(/-/g, ''), 'hex');
  if (uuid.length !== 16 || (answers.length !== QUESTIONS_PER_TREE && answers.length !== QUICK_QUESTIONS) || answers.some((a) => !Number.isInteger(a) || a < 0 || a > 3)) {
    throw new Error('bad guest answers');
  }
  const body = Buffer.alloc(BODY_BYTES);
  uuid.copy(body, 0);
  Buffer.from([...answers, ...Array<number>(QUESTIONS_PER_TREE - answers.length).fill(PAD)]).copy(body, 16);
  body.writeUInt32BE(nowS + GUEST_TOKEN_TTL_S, 16 + QUESTIONS_PER_TREE);
  randomBytes(NONCE_BYTES).copy(body, 16 + QUESTIONS_PER_TREE + 4);
  return Buffer.concat([body, mac(key, body)]).toString('base64url');
}

/** Checks the form, the MAC (constant time), the expiry and that the token re-encodes exactly. Returns null for anything else. */
export function verifyGuestToken(key: Buffer, token: string, nowS: number): GuestClaim | null {
  if (typeof token !== 'string' || token.length !== TOKEN_LEN) return null;
  const raw = Buffer.from(token, 'base64url');
  if (raw.length !== BODY_BYTES + MAC_BYTES || raw.toString('base64url') !== token) return null;
  const body = raw.subarray(0, BODY_BYTES);
  const tag = raw.subarray(BODY_BYTES);
  if (!timingSafeEqual(tag, mac(key, body))) return null;
  const expiresAt = body.readUInt32BE(16 + QUESTIONS_PER_TREE);
  if (expiresAt <= nowS) return null;
  const hex = body.subarray(0, 16).toString('hex');
  const treeId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  const slots = [...body.subarray(16, 16 + QUESTIONS_PER_TREE)];
  const answers = slots.slice(0, slots[QUICK_QUESTIONS] === PAD ? QUICK_QUESTIONS : QUESTIONS_PER_TREE);
  if (answers.some((a) => a > 3) || slots.slice(answers.length).some((a) => a !== PAD)) return null;
  return { treeId, answers, expiresAt, hash: createHash('sha256').update(token).digest() };
}
