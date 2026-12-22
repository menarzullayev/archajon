import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pumpOutboxes, outboxHandler } from '../src/outbox-consumer.js';
import { fetchUsdRates, refreshRates } from '../src/rates.js';
import { purge, windowDays } from '../src/retention.js';
import { sweepExpiredFiles } from '../src/files-sweep.js';
import { HANDLERS, type HandlerCtx, type MaintenancePort, type Schema } from '../src/scheduler.js';
import { mediaDir } from './helpers.js';

type Call = { schema: Schema; sql: string; params: unknown[] };
function fakePort(answers: (c: Call) => Record<string, unknown>[] | undefined = () => undefined) {
  const calls: Call[] = [];
  const port: MaintenancePort = {
    tx: (schema, fn) => fn((sql, params = []) => port.query(schema, sql, params)),
    async query(schema, sql, params = []) { const c = { schema, sql, params }; calls.push(c); return answers(c) ?? []; },
  };
  return { port, calls };
}
const ctx = (port: MaintenancePort, o: Partial<HandlerCtx> = {}): HandlerCtx => ({ port, sql: undefined as never, mediaDir: mediaDir(), log: () => {}, ...o });
const ID = '11111111-2222-4333-8444-555555555555';

describe('outbox reactions', () => {
  it('user.deleted: the person is erased from bot, jobs and ledger too', async () => {
    const { port, calls } = fakePort();
    await outboxHandler('core', port)({ id: 1, topic: 'user.deleted.v1', payload: { userId: 42 } });
    expect(calls.map((c) => `${c.schema}:${c.sql.match(/\w+\.\w+/)![0]}`)).toEqual(['bot:bot.anonymize_user', 'jobs:jobs.erase_user_files', 'ledger:ledger.record_user_deletion']);
    expect(calls.every((c) => c.params[0] === 42)).toBe(true);
  });
  it('idea 47: a synthetic (load-test) guesser makes no push and no picture for the owner; the achievements still run', async () => {
    const { port, calls } = fakePort((c) => (c.sql.includes('count(*)') ? [{ n: 4, total: 8 }] : undefined));
    await outboxHandler('core', port)({ id: 9, topic: 'guess.submitted.v1', payload: { treeId: ID, ownerId: 7, guesserId: 9_000_000_000_123, score: 9 } });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.sql).toContain('grant_achievements');
  });
  it('guess, job and gift events become notifications / gifts with idempotent keys', async () => {
    const { port, calls } = fakePort((c) => (c.sql.includes('count(*)') ? [{ n: 4, total: 8 }] : undefined));
    await outboxHandler('core', port)({ id: 2, topic: 'guess.submitted.v1', payload: { treeId: ID, ownerId: 7, guesserId: 8, score: 9 } });
    await outboxHandler('jobs', port)({ id: 3, topic: 'job.finished.v1', payload: { jobId: ID, userId: 7, ok: true } });
    await outboxHandler('ledger', port)({ id: 4, topic: 'gift.paid.v1', payload: { orderId: ID, treeId: ID, senderId: 8, ownerId: 7, giftId: 'star', stars: 50 } });
    expect(calls[0]!.params).toEqual(['guess.submitted.v1', 7, ID, 8]);   // FLOWS-1: the achievements first, then the notification
    // B3: the push carries the score and the balls on the tree (the count of its answers, deleted ones not counted)
    expect(calls[1]).toMatchObject({ schema: 'core', params: [ID] });
    expect(calls[1]!.sql).toContain('deleted_at is null');
    expect(calls[1]!.sql).toContain('core.tree_questions');   // idea 1: the score is out of the tree's own question count
    expect(calls[2]!.params).toEqual([7, 'guess_received', JSON.stringify({ treeId: ID, score: 9, total: 8, count: 4 }), `guess:${ID}:8`]);
    // idea 2+3: the owner's picture of the tree is queued in a 5-minute window, unless the friend-answer switch mutes it
    expect(calls[3]!.params).toEqual([7, 'result_picture']);
    expect(calls[4]!.sql).toContain('jobs.enqueue');
    expect(calls[4]!.params).toEqual([7, 'result_picture', JSON.stringify({ treeId: ID }), `rp:${ID}:${Math.floor(Date.now() / (5 * 60_000))}`]);
    expect(calls[5]).toMatchObject({ schema: 'jobs', params: [ID] });   // ARCHA.61: the kind is read first (a card job sends no push)
    expect(calls[6]!.params).toEqual([7, 'job_done', JSON.stringify({ jobId: ID, ok: true }), `job:${ID}`]);
    expect(calls[7]!.params).toEqual([ID, ID, 8, 'star', 50]);
    expect(calls.filter((c) => c.schema !== 'jobs').every((c) => c.schema === 'core')).toBe(true);
  });
  it('a paid Stars unlock opens the letter (or the whole box) for its owner, keyed by the charge; a bad payload is refused', async () => {
    const { port, calls } = fakePort();
    await outboxHandler('ledger', port)({ id: 20, topic: 'letter.unlock_paid.v1', payload: { ownerId: 7, letterId: 55, chargeId: 'ch-9', stars: 15 } });
    await outboxHandler('ledger', port)({ id: 21, topic: 'letter.unlock_paid.v1', payload: { ownerId: 7, letterId: null, chargeId: 'ch-10', stars: 39 } });
    expect(calls.map((c) => [c.schema, c.sql.match(/\w+\.\w+/)![0], c.params])).toEqual([['core', 'core.unlock_letters_paid', [7, 55, 'stars:ch-9']], ['core', 'core.unlock_letters_paid', [7, null, 'stars:ch-10']]]);
    await expect(outboxHandler('ledger', port)({ id: 22, topic: 'letter.unlock_paid.v1', payload: { ownerId: 7, chargeId: 'ch-11' } })).rejects.toThrow();
    expect(calls).toHaveLength(2);
    await outboxHandler('ledger', port)({ id: 23, topic: 'letter.unlock_paid.v1', payload: { ownerId: 7, letterId: 56, chargeId: 'ch-12', stars: 15, link: true } });
    expect(calls.at(-1)).toMatchObject({ schema: 'core', params: [7, 56] });
    expect(calls.at(-1)!.sql).toContain('core.unlock_link_letters_paid');
  });
  it('a refunded payment is announced to the user once (the key is the charge)', async () => {
    const { port, calls } = fakePort();
    await outboxHandler('ledger', port)({ id: 8, topic: 'payment.refunded.v1', payload: { userId: 7, chargeId: 'ch-1', kind: 'points_pack', stars: 19 } });
    expect(calls[0]!.params).toEqual(['ch-1']);   // the per-source purchase is marked refunded
    expect(calls[1]!.params).toEqual([7, 'payment_refunded', JSON.stringify({ kind: 'points_pack', stars: 19 }), 'refund:ch-1']);
  });
  it('a rejected refund request is announced to the user once', async () => {
    const { port, calls } = fakePort();
    await outboxHandler('ledger', port)({ id: 9, topic: 'refund.rejected.v1', payload: { userId: 7, chargeId: 'ch-2' } });
    expect(calls[0]!.params).toEqual([7, 'refund_rejected', '{}', 'refund-rejected:ch-2']);
  });
  it('a refunded gift leaves the tree', async () => {
    const { port, calls } = fakePort();
    await outboxHandler('ledger', port)({ id: 9, topic: 'gift.refunded.v1', payload: { orderId: ID } });
    expect(calls).toHaveLength(1);
    expect([calls[0]!.schema, calls[0]!.sql, calls[0]!.params]).toEqual(['core', 'select core.remove_gift($1)', [ID]]);
  });
  it('other topics are ignored; a malformed payload throws so it is retried and eventually dead-lettered', async () => {
    const { port, calls } = fakePort();
    await outboxHandler('core', port)({ id: 5, topic: 'points.changed.v1', payload: {} });
    expect(calls).toHaveLength(0);
    await expect(outboxHandler('core', port)({ id: 5, topic: 'tree.created.v1', payload: {} })).rejects.toThrow();
    expect(calls).toHaveLength(0);
    await expect(outboxHandler('core', port)({ id: 6, topic: 'user.deleted.v1', payload: { userId: 'x' } })).rejects.toThrow();
    expect(calls).toHaveLength(0);   // nothing was half-done
  });
  it('a pass skips a source that is not configured and reports failures per source', async () => {
    const { port } = fakePort();
    const logs: string[] = [];
    const r = await pumpOutboxes({ sources: (s) => (s === 'core' ? { schema: 'core', tx: async () => { throw new Error('db down'); } } : null), port, log: (m) => logs.push(m) });
    expect(r).toEqual({ handled: 0, failed: 0, deadLettered: 0 });
    expect(logs[0]).toContain('outbox core');
  });
});

describe('retention windows', () => {
  const cfg = (v: unknown) => fakePort((c) => (c.sql.includes('core.get_config') ? [{ v }] : undefined));
  it('read from app_config; anything that is not a number >= 1 falls back, so a bad value can never wipe data', async () => {
    expect(await windowDays(ctx(cfg(14).port), 'k', 90)).toBe(14);
    for (const bad of [0, -5, 'abc', null, NaN, true]) expect(await windowDays(ctx(cfg(bad).port), 'k', 90), String(bad)).toBe(90);
    expect(await windowDays(ctx({ ...cfg(1).port, query: async () => { throw new Error('core down'); } }), 'k', 90)).toBe(90);
    expect(await windowDays(ctx(cfg(7.9).port), 'k', 90)).toBe(7);
  });
  it('the purge of each schema gets its own windows in order', async () => {
    const f = fakePort((c) => (c.sql.includes('core.get_config') ? [{ v: c.params[0] === 'retention.job_events_days' ? 30 : 'x' }] : undefined));
    await purge(ctx(f.port), 'jobs', 'jobs.purge_expired', [['retention.job_events_days', 90], ['retention.jobs_days', 180]]);
    const last = f.calls.at(-1)!;
    expect([last.schema, last.sql, last.params]).toEqual(['jobs', 'select * from jobs.purge_expired($1, $2)', [30, 180]]);
  });
  it('every schedule that purges reads its windows from core', () => {
    for (const n of ['jobs.purge_expired', 'bot.purge_expired', 'ledger.purge_expired', 'analytics.purge_expired', 'analytics.drop_old_event_partitions']) expect('run' in HANDLERS[n]!, n).toBe(true);
  });
});

describe('exchange rates', () => {
  const feed = (rates: Record<string, number>, ok = true) => (async () => new Response(JSON.stringify({ result: 'success', rates }), { status: ok ? 200 : 503 })) as unknown as typeof fetch;
  const settings = (o: { enabled?: unknown; usd?: unknown } = {}) => (c: Call) => c.sql.includes('core.get_config') ? [{ v: c.params[0] === 'rates.refresh_enabled' ? (o.enabled ?? true) : (o.usd ?? 0.013) }] : c.sql.includes('set_rates') ? [{ n: JSON.parse(String(c.params[0])) ? Object.keys(JSON.parse(String(c.params[0]))).length : 0 }] : undefined;
  const ALL = { UZS: 12_500, KZT: 520, RUB: 90, TRY: 35, EUR: 0.92, GBP: 0.79 };
  it('per_star = USD per Star x the USD rate, written through the ledger function, marked with its source', async () => {
    const f = fakePort(settings());
    expect(await refreshRates(ctx(f.port, { fetch: feed(ALL) }))).toBe(7);
    const set = f.calls.find((c) => c.sql.includes('set_rates'))!;
    expect(set.schema).toBe('ledger');
    expect(JSON.parse(String(set.params[0]))).toMatchObject({ USD: 0.013, UZS: 162.5, EUR: 0.01196 });
    expect(set.params[1]).toBe('open.er-api.com');
  });
  it('can be switched off; refuses a silly Star price; refuses a feed with too few currencies; falls back to the second feed', async () => {
    const off = fakePort(settings({ enabled: false }));
    expect(await refreshRates(ctx(off.port, { fetch: feed(ALL) }))).toBe(0);
    expect(off.calls.some((c) => c.sql.includes('set_rates'))).toBe(false);
    await expect(refreshRates(ctx(fakePort(settings({ usd: 5 })).port, { fetch: feed(ALL) }))).rejects.toThrow(/stars.usd_per_star/);
    await expect(refreshRates(ctx(fakePort(settings()).port, { fetch: feed({ EUR: 1 }) }))).rejects.toThrow(/too few/);
    let n = 0;
    const flaky = (async (u: string) => (++n === 1 ? new Response('x', { status: 503 }) : new Response(JSON.stringify({ rates: { EUR: 0.9 } }), { status: 200 }))) as unknown as typeof fetch;
    expect((await fetchUsdRates(flaky)).source).toBe('frankfurter.app');
    await expect(fetchUsdRates((async () => new Response('x', { status: 500 })) as unknown as typeof fetch)).rejects.toThrow(/no exchange-rate source/);
  });
});

describe('expired file sweep', () => {
  it('deletes the files and marks them; a path outside MEDIA_DIR is never touched but is still marked so it does not come back', async () => {
    const dir = mediaDir();
    writeFileSync(join(dir, 'out', 'a.mp4'), 'x'); mkdirSync(join(dir, '..', 'victim-dir'), { recursive: true }); writeFileSync(join(dir, '..', 'victim-dir', 'keep.txt'), 'keep');
    const f = fakePort((c) => (c.sql.includes('files_to_delete') ? [{ source: 'asset', id: 'a1', path: 'out/a.mp4' }, { source: 'input', id: 'i1', path: '../victim-dir/keep.txt' }, { source: 'asset', id: 'a2', path: 'out/already-gone.mp4' }] : undefined));
    expect(await sweepExpiredFiles(ctx(f.port, { mediaDir: dir }))).toBe(3);
    expect(existsSync(join(dir, 'out', 'a.mp4'))).toBe(false);
    expect(existsSync(join(dir, '..', 'victim-dir', 'keep.txt'))).toBe(true);
    expect(f.calls.filter((c) => c.sql.includes('mark_file_deleted')).map((c) => c.params)).toEqual([['asset', 'a1'], ['input', 'i1'], ['asset', 'a2']]);
  });
});
