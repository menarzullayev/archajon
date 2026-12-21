import type { Hono } from 'hono';
import { z } from 'zod';
import { QUESTIONS_PER_TREE, QUICK_QUESTIONS, optionsFor, questionsFor } from '../domain.ts';
import { ApiError } from '../errors.ts';
import { parseBody, treeIdParam, type AppEnv, type Deps } from '../http.ts';
import { signGuestToken, verifyGuestToken } from '../guest-token.ts';
import { creditReferral, recordGuessTx } from './trees.ts';

/**
 * Idea 31: play in the browser with no sign-up; the result is claimed later by a connected person.
 * Threat model (also in the PR):
 * - Nothing about a guest is stored. Issuing a token writes nothing; the claim writes only the token's SHA-256 (core.guest_tokens_used).
 * - Correct answers never leave the server; the guest sees the score of their own attempt only.
 * - Scoring is limited per client address and tree (3 a day), and per tree for all clients (300 an hour), so answers cannot be found by trying.
 * - A token is one set of answers, MAC-signed with GUEST_TOKEN_KEY, expires after 24 h, and is used once (the claim's insert is in the
 *   same transaction as the answer; a failed claim rolls it back). A token cannot be edited to change the score: the server scores at claim.
 * - One Telegram account per tree stays the real limit (core.guesses unique per tree and person); a guest may play again and get a new token.
 * - Closed trees refuse both scoring and claims; a claim needs the normal consent and age gate (under 13 saves nothing).
 * The whole feature is off unless GUEST_TOKEN_KEY is set.
 */
const Answers = z.object({ answers: z.array(z.number().int().min(0).max(3)).min(QUICK_QUESTIONS).max(QUESTIONS_PER_TREE) }).strict();
const ClaimBody = z
  .strictObject({
    token: z.string().min(1).max(64),
    displayName: z.string().trim().min(1).max(32).optional(),
    hideName: z.boolean().optional(),
  })
  .refine((b) => b.hideName === true || b.displayName !== undefined);

function guestKey(config: Deps['config']): Buffer | null {
  const k = config.GUEST_TOKEN_KEY;
  if (!k) return null;
  const buf = Buffer.from(k, 'base64');
  return buf.length >= 32 ? buf : null;
}

export function registerGuest(app: Hono<AppEnv>, { sql, config, ledger }: Deps): void {
  const limited = async (key: string, windowS: number, max: number) => {
    const [r] = await sql<{ ok: boolean }[]>`select core.hit_rate_limit(${key}, ${windowS}, ${max}) as ok`;
    if (!r!.ok) throw new ApiError(429, 'RATE_LIMITED');
  };
  const clientOf = (c: { req: { header(name: string): string | undefined } }) => (c.req.header('cf-connecting-ip') ?? 'none').slice(0, 64);

  // the questions without the correct answers
  app.get('/v1/guest/trees/:id', async (c) => {
    const id = treeIdParam(c);
    if (!guestKey(config)) throw new ApiError(404, 'NOT_FOUND');
    await limited(`gq:${clientOf(c)}`, 3600, 120);
    const [t] = await sql<{ title: string; visibility: string }[]>`select title, visibility from core.trees where id = ${id} and deleted_at is null`;
    if (!t) throw new ApiError(404, 'NOT_FOUND');
    if (t.visibility === 'closed') throw new ApiError(403, 'TREE_CLOSED');
    const qs = await sql<{ position: number; body: string; options: string[]; emojis: string[] | null; lang: string }[]>`
      select tq.position::int as position, q.body, q.options, q.emojis, q.lang
      from core.tree_questions tq join core.questions q on q.id = tq.question_id
      where tq.tree_id = ${id} order by tq.position`;
    // the page opens in the tree's own language (the questions' language); the guest may change it
    return c.json({ treeId: id, title: t.title, lang: qs[0]?.lang ?? 'uz', questions: qs.map((q) => ({ body: q.body, options: q.options, emojis: q.emojis })) });
  });

  // scores an attempt and issues the token; writes nothing
  app.post('/v1/guest/trees/:id/score', async (c) => {
    const id = treeIdParam(c);
    const b = await parseBody(c, Answers);
    const key = guestKey(config);
    if (!key) throw new ApiError(404, 'NOT_FOUND');
    await limited(`gs:${clientOf(c)}:${id}`, 86400, 3);
    await limited(`gs:all:${id}`, 3600, 300);
    const [t] = await sql<{ visibility: string; topic: string }[]>`select visibility, topic from core.trees where id = ${id} and deleted_at is null`;
    if (!t) throw new ApiError(404, 'NOT_FOUND');
    if (t.visibility === 'closed') throw new ApiError(403, 'TREE_CLOSED');
    const correct = await sql<{ correct_option: number }[]>`
      select correct_option::int as correct_option from core.tree_questions where tree_id = ${id} order by position`;
    if (correct.length !== questionsFor(t.topic)) throw new ApiError(404, 'NOT_FOUND');
    if (b.answers.length !== correct.length || b.answers.some((a) => a >= optionsFor(t.topic))) throw new ApiError(400, 'INVALID_BODY');
    const score = b.answers.reduce((n, a, i) => n + (a === correct[i]!.correct_option ? 1 : 0), 0);
    const nowS = Math.floor(Date.now() / 1000);
    const token = signGuestToken(key, id, b.answers, nowS);
    return c.json({ treeId: id, score, token, expiresInSeconds: 24 * 3600 });
  });

  // a connected person (consent and age gate applied by the normal /v1 middleware) saves a guest's result on the tree
  app.post('/v1/me/guest-claim', async (c) => {
    const b = await parseBody(c, ClaimBody);
    const key = guestKey(config);
    if (!key) throw new ApiError(404, 'NOT_FOUND');
    const uid = c.get('userId');
    const v = verifyGuestToken(key, b.token, Math.floor(Date.now() / 1000));
    if (!v) throw new ApiError(400, 'GUEST_TOKEN_INVALID');
    const hidden = b.hideName === true;
    const out = await sql.begin(async (tx) => {
      await tx`delete from core.guest_tokens_used where expires_at < now()`;
      const ins = await tx`
        insert into core.guest_tokens_used (token_hash, expires_at) values (${v.hash}, to_timestamp(${v.expiresAt}))
        on conflict (token_hash) do nothing returning 1 as one`;
      if (ins.length === 0) throw new ApiError(409, 'GUEST_TOKEN_USED');
      // same transaction: a refused claim (closed tree, own tree, already answered) rolls the token back, so it is not burned
      return recordGuessTx(tx, { treeId: v.treeId, uid, answers: v.answers, displayName: b.displayName, hidden });
    });
    await creditReferral(sql, ledger, uid, out.ownerId);
    return c.json({ treeId: v.treeId, score: out.score, total: out.correctAnswers.length, guessCount: out.guessCount }, 201);
  });
}
