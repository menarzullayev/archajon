import { describe, expect, it } from 'vitest';
import { yourTurn } from '../src/outbox-consumer.js';
import type { Schema } from '../src/scheduler.js';

// ARCHA.28: a friend's first tree invites the owner of the first tree they answered (named answers only)
type Call = { schema: Schema; sql: string; params: unknown[] };
const TREE = '11111111-2222-4333-8444-555555555555';

function fakeQ(o: { ownTrees: number; answer?: { owner_id: number; name: string } | null; muted?: boolean }) {
  const calls: Call[] = [];
  const q = async (schema: Schema, sql: string, params: unknown[] = []) => {
    calls.push({ schema, sql, params });
    if (sql.includes('count(*)')) return [{ n: o.ownTrees }];
    if (sql.includes('g.display_name')) return o.answer ? [o.answer] : [];
    if (sql.includes('push_muted')) return [{ m: o.muted === true }];
    return [];
  };
  return { q, calls };
}

describe('your turn push (ARCHA.28)', () => {
  it('a friend with a named answer makes their first tree: the owner of that answered tree is invited once', async () => {
    const { q, calls } = fakeQ({ ownTrees: 1, answer: { owner_id: 7, name: 'Dilshod' } });
    await yourTurn(q, 8, TREE);
    const enq = calls.find((c) => c.sql.includes('enqueue_notification'));
    expect(enq!.params).toEqual([7, 'your_turn', JSON.stringify({ treeId: TREE, name: 'Dilshod' }), `your_turn:7:${TREE}`]);
  });
  it('an anonymous answer never triggers the push (the query only reads named answers and says so)', async () => {
    const { q, calls } = fakeQ({ ownTrees: 1, answer: null });
    await yourTurn(q, 8, TREE);
    expect(calls.some((c) => c.sql.includes('enqueue_notification'))).toBe(false);
    expect(calls.find((c) => c.sql.includes('g.display_name'))!.sql).toContain('g.name_hidden = false');
  });
  it('only the first tree of the friend is announced', async () => {
    const { q, calls } = fakeQ({ ownTrees: 2, answer: { owner_id: 7, name: 'Dilshod' } });
    await yourTurn(q, 8, TREE);
    expect(calls).toHaveLength(1);
  });
  it('a muted friend-answer switch cancels the push', async () => {
    const { q, calls } = fakeQ({ ownTrees: 1, answer: { owner_id: 7, name: 'Dilshod' }, muted: true });
    await yourTurn(q, 8, TREE);
    expect(calls.some((c) => c.sql.includes('enqueue_notification'))).toBe(false);
  });
});
