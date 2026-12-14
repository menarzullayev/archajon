// Endpoint latency with 1M users, 1M trees and 3M guesses. Heavy (several minutes), so it only runs with API_LATENCY=1:
//   API_LATENCY=1 pnpm --filter @archajon/api exec vitest run test/latency.test.ts
// Numbers are for the embedded PostgreSQL on the development machine: they show that the endpoints do not scan (a plan regression shows up as
// orders of magnitude), they are not a production promise. Set API_LATENCY_OUT=<file> to keep the table as JSON.
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { signSession } from '../src/auth.ts';
import { SESSION_KEY, call, guessBody, initDataFor, makeEnv, type Env } from './helpers.ts';

const USERS = 1_000_000;
const HOT = 200_000;                 // trees 1..HOT also get their 10 questions (quiz / guess need them); the rest are view-only
const BASE = 5_000_000_000;          // far above the ids the other test files use
const FRESH = 9_000_000_000;         // users that have not guessed or written anything: every guess/letter they send is new
const FRESH_N = 6000;
const P99_LIMIT_MS = Number(process.env.API_P99_MS ?? 250);

async function seed(env: Env, log: (s: string) => void) {
  const a = env.admin;
  const step = async (name: string, f: () => Promise<unknown>) => { const t = performance.now(); await f(); log(`seed ${name}: ${Math.round((performance.now() - t) / 1000)} s`); };
  await a`set session_replication_role = replica`;   // bulk load: the rows are built consistent on purpose
  await step('questions', () => a`insert into core.questions(topic, lang, body, options) select 'friends', 'uz', 'Savol raqami ' || g || '?', '["A","B","C","D"]'::jsonb from generate_series(1, 40) g`);
  await step('users', () => a`insert into core.users(id, first_name, region, language_code, created_at)
    select ${BASE}::bigint + g, 'U' || g, (array['samarqand','buxoro','toshkent','xorazm'])[1 + g % 4], 'uz', now() - (g % 1000) * interval '1 minute' from generate_series(1, ${USERS}) g`);
  await step('fresh users', () => a`insert into core.users(id, first_name, region) select ${FRESH}::bigint + g, 'F' || g, 'samarqand' from generate_series(1, ${FRESH_N}) g`);
  await step('trees', () => a`insert into core.trees(owner_id, title, topic, level) select ${BASE}::bigint + g, 'T' || g, 'friends', 'silver' from generate_series(1, ${USERS}) g`);
  await step('tree questions (hot trees)', () => a`insert into core.tree_questions(tree_id, position, question_id, correct_option)
    select t.id, p, 1 + ((p + (t.owner_id % 7))::int % 30), (p % 4) from core.trees t, generate_series(1, 10) p where t.owner_id <= ${BASE}::bigint + ${HOT}`);
  await step('guesses (3 per tree)', () => a`insert into core.guesses(tree_id, guesser_id, display_name, score, answers, created_at)
    select t.id, ${BASE}::bigint + 1 + ((t.owner_id - ${BASE}::bigint + k * 7919) % ${USERS}), 'G' || k, ((t.owner_id + k) % 11)::smallint, '[0,1,2,3,0,1,2,3,0,1]'::jsonb, now() - random() * interval '3 days'
    from core.trees t, generate_series(1, 3) k`);
  await step('letters (1 per 2 trees)', () => a`insert into core.letters(tree_id, author_id, body, hint_letter)
    select g.tree_id, g.guesser_id, 'a wish', 'G' from core.guesses g where g.display_name = 'G1' and g.tree_id::text < '8'`);
  await a`set session_replication_role = origin`;
  await step('analyze', async () => { for (const t of ['users', 'trees', 'tree_questions', 'guesses', 'letters', 'questions']) await a.unsafe(`analyze core.${t}`); });
  await step('refresh leaderboard cache', () => a`select * from core.refresh_leaderboard()`);
}

async function measure(name: string, n: number, conc: number, fn: (i: number) => Promise<{ status: number; json?: unknown }>) {
  const times: number[] = []; let errors = 0; let next = 0; let sample: unknown;
  await Promise.all(Array.from({ length: conc }, async () => {
    for (;;) {
      const i = next++; if (i >= n) return;
      const t = performance.now(); const r = await fn(i); times.push(performance.now() - t);
      if (r.status >= 400) { errors++; sample ??= r.json; }
    }
  }));
  times.sort((x, y) => x - y);
  const q = (p: number) => Math.round(times[Math.min(times.length - 1, Math.floor(times.length * p))]! * 10) / 10;
  return { name, n, conc, errors, ...(sample ? { sample: JSON.stringify(sample) } : {}), p50: q(0.5), p95: q(0.95), p99: q(0.99), max: Math.round(times.at(-1)! * 10) / 10 };
}

describe.skipIf(!process.env.API_LATENCY)('endpoint latency with 1M users, 1M trees and 3M guesses', () => {
  it('every endpoint stays under the p99 limit with zero errors and a consistent database', async () => {
    const env = await makeEnv();
    try {
      const t0 = performance.now();
      await seed(env, (s) => console.log(s));
      console.log(`seeded in ${Math.round((performance.now() - t0) / 1000)} s`);
      const tok = (id: number) => signSession(id, env.clock.ms, 900, SESSION_KEY);
      const rnd = () => BASE + 1 + Math.floor(Math.random() * USERS);
      const hotOwner = () => BASE + 1 + Math.floor(Math.random() * HOT);
      const hot = (await env.admin<{ id: string; owner_id: number }[]>`select id, owner_id from core.trees where owner_id <= ${BASE}::bigint + ${HOT} order by owner_id limit 6000`).map((r) => ({ id: r.id, owner: r.owner_id }));
      const anyTree = (await env.admin<{ id: string }[]>`select id from core.trees tablesample bernoulli (0.5) limit 5000`).map((r) => r.id);
      const pick = <T>(xs: T[], i: number) => xs[i % xs.length]!;
      const fresh = (i: number) => FRESH + 1 + (i % FRESH_N);
      const results = [
        await measure('GET /v1/me', 3000, 16, () => call(env, 'GET', '/v1/me', { token: tok(rnd()) })),
        await measure('POST /v1/auth (existing user)', 2000, 16, () => { const id = rnd(); return call(env, 'POST', '/v1/auth', { body: { initData: initDataFor(env, { id, first_name: `U${id - BASE}` }) } }); }),
        await measure('GET /v1/trees/:id', 3000, 16, (i) => call(env, 'GET', `/v1/trees/${pick(anyTree, i)}`, { token: tok(rnd()) })),
        await measure('GET /v1/trees/me', 2000, 16, () => call(env, 'GET', '/v1/trees/me', { token: tok(rnd()) })),
        await measure('GET /v1/trees/:id/quiz', 2000, 16, (i) => call(env, 'GET', `/v1/trees/${pick(hot, i).id}/quiz`, { token: tok(rnd()) })),
        await measure('POST /v1/trees/:id/guess', 3000, 16, (i) => call(env, 'POST', `/v1/trees/${pick(hot, i).id}/guess`, { token: tok(fresh(i)), body: guessBody([0, 1, 2, 3, 0, 1, 2, 3, 0, 1], 'Fresh') })),
        await measure('GET /v1/trees/:id/ornaments', 3000, 16, (i) => call(env, 'GET', `/v1/trees/${pick(anyTree, i)}/ornaments?limit=50`, { token: tok(rnd()) })),
        await measure('GET /v1/leaderboard?scope=day (cache)', 1500, 16, () => call(env, 'GET', '/v1/leaderboard?scope=day', { token: tok(rnd()) })),
        await measure('GET /v1/leaderboard?scope=region (cache)', 1500, 16, () => call(env, 'GET', '/v1/leaderboard?scope=region', { token: tok(rnd()) })),
        await measure('GET /v1/leaderboard?scope=friends (live)', 1000, 16, () => call(env, 'GET', '/v1/leaderboard?scope=friends', { token: tok(rnd()) })),
        await measure('POST /v1/trees/:id/letters', 2000, 16, (i) => call(env, 'POST', `/v1/trees/${pick(hot, i).id}/letters`, { token: tok(fresh(i + 1)), body: { body: 'happy new year' } })),
        await measure('GET /v1/trees/me/letters', 1000, 16, () => call(env, 'GET', '/v1/trees/me/letters', { token: tok(hotOwner()) })),
        await measure('POST /v1/reports', 1000, 16, (i) => call(env, 'POST', '/v1/reports', { token: tok(fresh(i + 2)), body: { targetKind: 'user', targetId: String(rnd()), reason: 'spam' } })),
        await measure('GET /v1/me/deletion', 1500, 16, () => call(env, 'GET', '/v1/me/deletion', { token: tok(rnd()) })),
      ];
      console.table(results);
      if (process.env.API_LATENCY_OUT) writeFileSync(process.env.API_LATENCY_OUT, JSON.stringify({ users: USERS, trees: USERS, guesses: USERS * 3, limitP99ms: P99_LIMIT_MS, results }, null, 2));
      for (const r of results) { expect(r.errors, `${r.name}: errors (${(r as { sample?: string }).sample ?? ''})`).toBe(0); expect(r.p99, `${r.name}: p99 ms`).toBeLessThan(P99_LIMIT_MS); }
      // consistency on the trees that took new guesses: the stored level equals the level of the stored count
      const bad = await env.admin`select count(*)::int as n from (select t.id from core.trees t join core.guesses g on g.tree_id = t.id where t.owner_id <= ${BASE}::bigint + ${HOT}
        group by t.id, t.level having t.level <> case when count(*) >= 25 then 'diamond' when count(*) >= 10 then 'gold' when count(*) >= 3 then 'silver' else 'plain' end) x`;
      expect(bad[0]!.n).toBe(0);
    } finally { await env.close(); }
  }, 1_800_000);
});
