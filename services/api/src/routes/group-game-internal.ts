// Owner decision 81: what the bot's group game asks of the server (HMAC only, no session): the questions of a game and the points of a finished one.
// The game itself (lobby, rounds, scores) lives in the bot's own tables (bot.group_games); money rules stay in the ledger.
import type { Hono } from 'hono';
import { z } from 'zod';
import { GROUP_GAME, GROUP_GAME_POINTS, LANGS } from '@archajon/shared';
import { ApiError } from '../errors.ts';
import { internalBody } from '../internal-auth.ts';
import type { AppEnv, Ctx, Deps } from '../http.ts';
import { nameQuestion } from '../domain.ts';
import { LedgerError } from '../ledger-client.ts';

export const GroupGameQuestionsBody = z.strictObject({ lang: z.enum(LANGS), userIds: z.array(z.number().int().positive()).min(1).max(GROUP_GAME.rounds) });
export const GroupGameRewardBody = z.strictObject({ gameId: z.uuid(), userId: z.number().int().positive(), place: z.union([z.literal(1), z.literal(2), z.literal(3)]) });

interface Q { id: number; body: string; options: string[] }

export function registerGroupGameInternal(app: Hono<AppEnv>, deps: Deps): void {
  const { sql, config, ledger, now } = deps;
  const body = async <S extends z.ZodType>(c: Ctx, schema: S): Promise<z.infer<S>> => {
    const raw = await internalBody(c, config.INTERNAL_HMAC_KEY, now());
    try { return schema.parse(JSON.parse(raw)); } catch { throw new ApiError(400, 'INVALID_BODY'); }
  };

  // One question per round, in the order of `userIds` (the person each round is about). A person with a tree is asked one of their own tree's questions
  // (the answers stay secret: only the text and the four options leave; quick questions, with two, are never used); everyone else, and anyone whose tree questions ran out, gets a random question of the bank in `lang`.
  // No question repeats inside one game.
  app.post('/internal/group-game/questions', async (c) => {
    const b = await body(c, GroupGameQuestionsBody);
    const used: number[] = [];
    const out: { body: string; options: string[]; own: boolean }[] = [];
    for (const uid of b.userIds) {
      const [own] = await sql<Q[]>`
        select q.id, q.body, q.options from core.trees t
          join core.tree_questions tq on tq.tree_id = t.id join core.questions q on q.id = tq.question_id
         where t.owner_id = ${uid} and t.kind = 'personal' and t.deleted_at is null and not t.removed_by_moderation and q.active and q.topic <> 'quick' and q.id <> all(${used}::int[])
         order by random() limit 1`;
      const q = own ?? (await sql<Q[]>`
        select id, body, options from core.questions where active and author_id is null and lang = ${b.lang} and topic <> 'quick' and id <> all(${used}::int[])
          and (emojis is null or exists (select 1 from core.users where id = ${uid})) order by random() limit 1`)[0];
      if (!q) throw new ApiError(503, 'NOT_CONFIGURED');
      used.push(q.id);
      // a playful question names the person the round is about
      const [who] = q.body.includes('{name}') ? await sql<{ first_name: string }[]>`select first_name from core.users where id = ${uid}` : [];
      out.push({ body: nameQuestion(q.body, who?.first_name ?? '', b.lang), options: q.options, own: !!own });
    }
    return c.json({ questions: out });
  });

  // The ledger books the place's points once per (game, person): a replay answers duplicate. The ledger's own earn limit (5 a day) is the last wall; a refusal is final ("refused").
  app.post('/internal/group-game/reward', async (c) => {
    const b = await body(c, GroupGameRewardBody);
    const [u] = await sql<{ banned_at: Date | null; deleted_at: Date | null }[]>`select banned_at, deleted_at from core.users where id = ${b.userId}`;
    // a person who never opened the bot has no row yet: the ledger opens the account by itself and the points wait for them
    if (u?.deleted_at || u?.banned_at) return c.json({ status: 'refused', hasAccount: !!u });
    try {
      const r = await ledger.credit({ userId: b.userId, delta: GROUP_GAME_POINTS[b.place], reason: 'group_game', ref: b.gameId, idempotencyKey: `groupgame:${b.gameId}:${b.userId}` });
      return c.json({ status: r.duplicate ? 'duplicate' : 'paid', balance: r.balance, hasAccount: !!u });
    } catch (e) {
      if (e instanceof LedgerError && e.code === 'EARN_LIMIT') return c.json({ status: 'refused', hasAccount: !!u });
      throw new ApiError(502, 'PAYMENT_UNAVAILABLE');
    }
  });
}
