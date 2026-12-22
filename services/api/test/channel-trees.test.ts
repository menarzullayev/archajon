// Idea 44: a channel is tied to its admin's tree by the bot (signed); the first admin keeps it; no tree or a bad id is refused.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';
import { internalCall } from './matrix.ts';

let env: Env; let admin: string; let other: string;
const CH = '-1001234567890';
const put = (channel: string, ownerId: number) => internalCall(env, 'PUT', `/internal/channel-trees/${channel}`, { ownerId });

beforeAll(async () => { env = await makeEnv({}); });
afterAll(async () => { await env.close(); });
beforeEach(async () => {
  await reset(env);
  await seedQuestions(env);
  admin = await mkUser(env, 1, 'Admin');
  other = await mkUser(env, 2, 'Other');
  await mkUser(env, 3, 'Loner');   // a person with no tree
  await mkTree(env, admin);
  await mkTree(env, other);
});

describe('channel trees (idea 44)', () => {
  it('the verified admin links the channel to their own tree; the same admin may repeat the call', async () => {
    const r = await put(CH, 1);
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ channelId: -1001234567890 });
    const [row] = await env.admin<{ tree_id: string }[]>`select tree_id from core.channel_trees where channel_id = ${-1001234567890}`;
    expect(row!.tree_id).toBe(r.json.treeId);
    const again = await put(CH, 1);
    expect(again.status).toBe(200);
    expect(again.json.treeId).toBe(r.json.treeId);
  });

  it('a channel keeps its first admin: another person cannot take it over (409)', async () => {
    expect((await put(CH, 1)).status).toBe(200);
    const r = await put(CH, 2);
    expect(r.status).toBe(409);
    expect(r.json).toMatchObject({ error: 'CHANNEL_TAKEN' });
  });

  it('an admin without a tree gets 404 NO_TREE; a bad channel id is 400 INVALID_ID; an unsigned call is refused', async () => {
    const none = await put(CH, 3);
    expect(none.status).toBe(404);
    expect(none.json).toMatchObject({ error: 'NO_TREE' });
    expect((await put('123', 1)).status).toBe(400);
    const unsigned = await call(env, 'PUT', `/internal/channel-trees/${CH}`, { body: { ownerId: 1 } });
    expect(unsigned.status).toBe(401);
  });
});
