// PLAN section 5, scenario 7: endpoint latency with 1M accounts and 3M entries. Heavy (about 2 minutes), so it only runs with LEDGER_LATENCY=1:
//   LEDGER_LATENCY=1 pnpm --filter @archajon/ledger exec vitest run test/latency.test.ts
// The numbers are for the embedded PostgreSQL on the development machine: they show the endpoints do not scan (a plan regression shows up as
// orders of magnitude), they are not a production promise.
import { writeFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { admin, balanceOf, call, post, sql } from './helpers.js';

afterAll(async () => { await sql.end(); await admin.end(); });
const ACCOUNTS = 1_000_000;
const BASE = 5_000_000_000;   // far above the ids the other test files use
const P99_LIMIT_MS = Number(process.env.LEDGER_P99_MS ?? 250);

async function seed() {
  await admin`set session_replication_role = replica`;   // bulk load: the rows below are built consistent on purpose
  await admin`insert into ledger.accounts(user_id, balance) select ${BASE}::bigint + g, 3 from generate_series(1, ${ACCOUNTS}) g`;
  await admin`insert into ledger.entries(user_id, delta, balance_after, reason, idempotency_key)
              select ${BASE}::bigint + g, 1, k, 'signup_bonus', 'lat-' || g || '-' || k from generate_series(1, ${ACCOUNTS}) g, generate_series(1, 3) k`;
  await admin`set session_replication_role = origin`;
  await admin`analyze ledger.accounts`; await admin`analyze ledger.entries`;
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
  times.sort((a, b) => a - b);
  const q = (p: number) => Math.round(times[Math.min(times.length - 1, Math.floor(times.length * p))]! * 10) / 10;
  return { name, n, conc, errors, ...(sample ? { sample: JSON.stringify(sample) } : {}), p50: q(0.5), p95: q(0.95), p99: q(0.99), max: Math.round(times.at(-1)! * 10) / 10 };
}

describe.skipIf(!process.env.LEDGER_LATENCY)('endpoint latency with 1M accounts and 3M entries', () => {
  it('every endpoint stays under the p99 limit with zero errors, and the ledger is still consistent afterwards', async () => {
    const t0 = performance.now(); await seed();
    console.log(`seeded ${ACCOUNTS} accounts + ${ACCOUNTS * 3} entries in ${Math.round((performance.now() - t0) / 1000)} s`);
    const rnd = () => BASE + 1 + Math.floor(Math.random() * ACCOUNTS);
    const results = [
      await measure('GET /v1/balance/:id', 3000, 16, () => call('GET', `/v1/balance/${rnd()}`)),
      await measure('GET /v1/entitlements/:id', 2000, 16, () => call('GET', `/v1/entitlements/${rnd()}`)),
      await measure('GET /v1/prices', 1000, 16, () => call('GET', '/v1/prices')),
      await measure('POST /v1/entries (admin_adjust)', 2000, 16, (i) => post('/v1/entries', { userId: rnd(), delta: 1, reason: 'admin_adjust', idempotencyKey: `lat-e-${i}-${Math.random()}` })),
      await measure('POST /v1/spend (retry)', 2000, 16, (i) => post('/v1/spend', { userId: BASE + 1 + (i % ACCOUNTS), itemId: 'retry', idempotencyKey: `lat-spend-${i}` })),
      await measure('POST /v1/stars/paid (pack)', 1500, 16, (i) => { const u = rnd(); return post('/v1/stars/paid', { userId: u, telegramChargeId: `lat-p-${i}`, invoicePayload: JSON.stringify({ v: 1, kind: 'points_pack', itemId: 'pack_5', userId: u }), totalAmount: 19 }); }),
    ];
    console.table(results);
    if (process.env.LEDGER_LATENCY_OUT) writeFileSync(process.env.LEDGER_LATENCY_OUT, JSON.stringify({ accounts: ACCOUNTS, entries: ACCOUNTS * 3, limitP99ms: P99_LIMIT_MS, results }, null, 2));
    for (const r of results) { expect(r.errors, `${r.name}: errors`).toBe(0); expect(r.p99, `${r.name}: p99 ms`).toBeLessThan(P99_LIMIT_MS); }
    // consistency: every account's balance equals the sum of its entries (one full pass over 3M rows)
    const bad = await admin`select count(*) n from (select a.user_id from ledger.accounts a join ledger.entries e using (user_id) group by a.user_id, a.balance having a.balance <> sum(e.delta)) x`;
    expect(Number(bad[0]!.n)).toBe(0);
    expect(await balanceOf(BASE + 1)).toBeGreaterThanOrEqual(0);
  }, 900_000);
});
