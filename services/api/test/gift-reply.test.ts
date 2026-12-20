// Decision 53: the receiver of a gift answers it once (200 characters at most); the sender is told; the sender is never revealed to the receiver.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';
import { internalCall } from './matrix.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });

const RECEIVER = 81, SENDER = 777001, OTHER = 83;
const SENDER_NAME = 'SenderSecretName';
let rt = '', st = '', ot = '', tree = '';
beforeEach(async () => {
  await reset(env); await seedQuestions(env, 30);
  rt = await mkUser(env, RECEIVER, 'Receiver'); st = await mkUser(env, SENDER, SENDER_NAME); ot = await mkUser(env, OTHER, 'Other');
  tree = await mkTree(env, rt);
});
/** a gift the sender made to the receiver's tree (what core.record_gift stores when the ledger says the Stars were paid) */
async function gift(): Promise<string> {
  const id = randomUUID();
  await env.admin`select core.record_gift(${id}::uuid, ${tree}::uuid, ${SENDER}, 'candy', 15)`;
  return id;
}
const reply = (token: string, id: string, text: string) => call(env, 'POST', `/v1/me/gifts/${id}/reply`, { token, body: { text } });

describe('GET /v1/me/gifts', () => {
  it('lists the gifts on my tree, newest first, with my reply; the sender is nowhere in it', async () => {
    const a = await gift(); const b = await gift();
    const r = await call(env, 'GET', '/v1/me/gifts', { token: rt });
    expect(r.status).toBe(200);
    expect(r.json.gifts.map((g: { id: string }) => g.id).sort()).toEqual([a, b].sort());
    expect(r.json.gifts[0]).toEqual({ id: expect.any(String), giftId: 'candy', createdAt: expect.any(String), reply: null });
    await reply(rt, a, 'Rahmat!');
    const again = await call(env, 'GET', '/v1/me/gifts', { token: rt });
    expect(again.json.gifts.find((g: { id: string }) => g.id === a).reply).toEqual({ text: 'Rahmat!', createdAt: expect.any(String) });
    for (const text of [r.text, again.text]) { expect(text).not.toContain(String(SENDER)); expect(text).not.toContain(SENDER_NAME); expect(text).not.toMatch(/sender/i); }
  });
  it('is only mine: another person sees none of it; a refunded gift is gone', async () => {
    const a = await gift();
    expect((await call(env, 'GET', '/v1/me/gifts', { token: ot })).json.gifts).toEqual([]);
    await env.admin`update core.tree_gifts set deleted_at = now() where id = ${a}`;
    expect((await call(env, 'GET', '/v1/me/gifts', { token: rt })).json.gifts).toEqual([]);
  });
  it('needs a login', async () => { expect((await call(env, 'GET', '/v1/me/gifts')).status).toBe(401); });
});

describe('POST /v1/me/gifts/:id/reply', () => {
  it('stores the reply once; the second one is 409 ALREADY_REPLIED and changes nothing', async () => {
    const id = await gift();
    const r = await reply(rt, id, '  Rahmat, juda yoqdi!  ');
    expect([r.status, r.json]).toEqual([201, { id, text: 'Rahmat, juda yoqdi!', createdAt: expect.any(String) }]);
    const again = await reply(rt, id, 'Boshqa javob');
    expect([again.status, again.json.error]).toEqual([409, 'ALREADY_REPLIED']);
    const rows = await env.admin`select author_id, body from core.gift_replies where gift_id = ${id}`;
    expect(rows).toHaveLength(1);
    expect([Number(rows[0]!.author_id), rows[0]!.body]).toEqual([RECEIVER, 'Rahmat, juda yoqdi!']);
  });
  it('two replies at the same moment: exactly one is stored', async () => {
    const id = await gift();
    const rs = await Promise.all([reply(rt, id, 'bir'), reply(rt, id, 'ikki')]);
    expect(rs.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await env.admin`select 1 from core.gift_replies where gift_id = ${id}`).toHaveLength(1);
  });
  it('200 characters pass (counted as characters, not bytes), 201 and an empty text are refused', async () => {
    const a = await gift(); const b = await gift(); const c = await gift();
    expect((await reply(rt, a, 'ы'.repeat(200))).status).toBe(201);   // 400 bytes, 200 characters
    expect((await reply(rt, b, '😀'.repeat(200))).status).toBe(201);   // 200 code points
    expect((await reply(rt, c, 'a'.repeat(201))).json.error).toBe('INVALID_BODY');
    expect((await reply(rt, c, '   ')).json.error).toBe('INVALID_BODY');
    expect((await call(env, 'POST', `/v1/me/gifts/${c}/reply`, { token: rt, body: { text: 'ok', senderId: SENDER } })).status).toBe(400);   // nobody else's id can be named
    expect(await env.admin`select 1 from core.gift_replies where gift_id = ${c}`).toEqual([]);
  });
  it('only the owner of the tree the gift sits on: the sender, a stranger, a refunded or an unknown gift are 404; a bad id is 400', async () => {
    const id = await gift();
    for (const token of [st, ot]) expect((await reply(token, id, 'salom')).json.error).toBe('NOT_FOUND');
    expect((await reply(rt, randomUUID(), 'salom')).json.error).toBe('NOT_FOUND');
    expect((await reply(rt, 'not-a-uuid', 'salom')).json.error).toBe('INVALID_ID');
    await env.admin`update core.tree_gifts set deleted_at = now() where id = ${id}`;
    expect((await reply(rt, id, 'salom')).json.error).toBe('NOT_FOUND');
    expect(await env.admin`select 1 from core.gift_replies`).toEqual([]);
  });
  it('the text blocklist applies as for letters: nothing is stored and the sender is not told', async () => {
    const id = await gift();
    await env.admin`insert into core.text_blocklist(pattern, kind, severity) values ('badword', 'word', 'block')`;
    const r = await reply(rt, id, 'you BadWord you');
    expect([r.status, r.json.error]).toEqual([422, 'TEXT_BLOCKED']);
    expect(await env.admin`select 1 from core.gift_replies`).toEqual([]);
    expect(await env.admin`select 1 from core.notifications where kind = 'gift_reply'`).toEqual([]);
    expect((await reply(rt, id, 'toza matn')).status).toBe(201);   // the refusal did not use up the one reply
  });
  it('is rate limited per person', async () => {
    let last = 0;
    for (let i = 0; i < 21; i++) last = (await reply(rt, randomUUID(), 'salom')).status;
    expect(last).toBe(429);
  });
});

describe('the sender is told, and never revealed to the receiver', () => {
  it('queues one gift_reply push for the SENDER with the gift and the text, none for the receiver; nothing in the receiver\'s answers names the sender', async () => {
    const id = await gift();
    const r = await reply(rt, id, 'Rahmat!');
    await reply(rt, id, 'yana');   // a refused repeat queues nothing more
    const pushes = await env.admin`select user_id, kind, payload, transactional from core.notifications where kind = 'gift_reply'`;
    expect(pushes).toHaveLength(1);
    expect(Number(pushes[0]!.user_id)).toBe(SENDER);
    expect(pushes[0]!.payload).toMatchObject({ giftId: 'candy', body: 'Rahmat!' });
    expect(pushes[0]!.transactional).toBe(false);   // a value push: /stop and the settings silence it
    expect(await env.admin`select 1 from core.notifications where kind = 'gift_reply' and user_id = ${RECEIVER}`).toEqual([]);
    expect(r.text).not.toContain(String(SENDER));
    expect(r.text).not.toContain(SENDER_NAME);
    // the reply row itself holds the receiver only
    const cols = (await env.admin`select column_name from information_schema.columns where table_schema = 'core' and table_name = 'gift_replies'`).map((c) => c.column_name);
    expect(cols.sort()).toEqual(['author_id', 'body', 'created_at', 'gift_id']);
  });
  it('the "gift received" push now carries the order id (what the chat\'s "Javob yozish" button points at), still not the sender', async () => {
    const id = await gift();
    const [n] = await env.admin`select payload from core.notifications where kind = 'gift_received' and user_id = ${RECEIVER}`;
    expect(n!.payload).toMatchObject({ orderId: id, giftId: 'candy', treeId: tree });
    expect(JSON.stringify(n!.payload)).not.toContain(String(SENDER));
  });
  it('a person who deleted the account takes the replies they wrote with them', async () => {
    const id = await gift();
    await reply(rt, id, 'Rahmat!');
    await env.admin`update core.users set deleted_at = now() where id = ${RECEIVER}`;
    expect(await env.admin`select 1 from core.gift_replies where gift_id = ${id}`).toEqual([]);
  });
});

describe('POST /internal/users/:id/gifts/reply (the chat)', () => {
  it('writes the reply for the person in the signed path; the same rules apply', async () => {
    const id = await gift();
    const r = await internalCall(env, 'POST', `/internal/users/${RECEIVER}/gifts/reply`, { giftId: id, text: 'Rahmat!' });
    expect([r.status, r.json.text]).toEqual([201, 'Rahmat!']);
    expect((await internalCall(env, 'POST', `/internal/users/${RECEIVER}/gifts/reply`, { giftId: id, text: 'yana' })).json.error).toBe('ALREADY_REPLIED');
    const other = await gift();
    expect((await internalCall(env, 'POST', `/internal/users/${OTHER}/gifts/reply`, { giftId: other, text: 'salom' })).json.error).toBe('NOT_FOUND');
    expect((await internalCall(env, 'POST', `/internal/users/${RECEIVER}/gifts/reply`, { giftId: other, text: 'x'.repeat(201) })).json.error).toBe('INVALID_BODY');
    expect((await internalCall(env, 'POST', `/internal/users/${RECEIVER}/gifts/reply`, { giftId: other, text: 'ok', userId: SENDER })).status).toBe(400);
  });
  it('is refused without a valid signature', async () => {
    const id = await gift();
    expect((await call(env, 'POST', `/internal/users/${RECEIVER}/gifts/reply`, { body: { giftId: id, text: 'salom' } })).status).toBe(401);
  });
});
