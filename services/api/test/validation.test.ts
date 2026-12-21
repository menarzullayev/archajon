import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { parseKeyRing } from '@archajon/shared';
import { OPS, type Op } from '../src/openapi.ts';
import { call, makeEnv, mkUser, reset, seedQuestions, type Env } from './helpers.ts';
import { VALID_BODY, internalCall, opKey, signedHeaders, urlOf } from './matrix.ts';

const ring = parseKeyRing(JSON.stringify({ current: 1, keys: { 1: randomBytes(32).toString('base64') } }));
let env: Env, user: string, staff: string;
beforeAll(async () => { env = await makeEnv({}, { secrets: { ring, pepper: 'p'.repeat(40) } }); });
afterAll(async () => { await env.close(); });
beforeEach(async () => {
  await reset(env);
  await env.admin`delete from core.group_members`;
  await seedQuestions(env, 30);
  user = await mkUser(env, 2); staff = await mkUser(env, 9);
  await env.admin`insert into core.admin_users(user_id, role) values (9, 'moderator')`;
  await internalCall(env, 'POST', '/internal/groups/-1001/members', { userId: 2, title: 'G', present: true });   // so the secrets routes reach their own validation
});

const send = (o: Op, o2: { body?: unknown; raw?: string; query?: string; path?: Record<string, string> } = {}) => {
  const token = o.auth === 'staff' ? staff : user;
  const url = urlOf(o, o2.path) + (o2.query ?? '');
  const m = o.method.toUpperCase();
  if (o.auth === 'hmac') {
    const raw = o2.raw ?? (o2.body === undefined ? '' : JSON.stringify(o2.body));
    return call(env, m, url, { ...(raw !== '' ? { raw } : {}), headers: signedHeaders(raw, { nowMs: env.clock.ms }) });
  }
  return call(env, m, url, { token, ...(o2.raw !== undefined ? { raw: o2.raw } : o2.body !== undefined ? { body: o2.body } : {}) });
};

/** A value of a clearly different type from the one in the sample. */
const WRONG: Record<string, unknown> = { string: 12345, integer: 'not-a-number', number: 'not-a-number', boolean: 'yes', array: 'not-an-array', object: 'not-an-object' };
const wrong = (prop: { type?: string; enum?: unknown[] }): unknown => (prop.type ? WRONG[prop.type] : 'zz-not-allowed');

describe('request bodies', () => {
  it('every operation with a body refuses non-JSON, an empty object, a missing required field, a wrong type and an extra field', async () => {
    let cases = 0;
    for (const o of OPS.filter((x) => x.body)) {
      const key = opKey(o);
      const base = VALID_BODY[key] as Record<string, unknown>;
      expect(base, `${key}: VALID_BODY sample`).toBeDefined();
      const bad = async (what: string, args: { body?: unknown; raw?: string }) => {
        const r = await send(o, args);
        cases++;
        expect([r.status, ['INVALID_JSON', 'INVALID_BODY'].includes(r.json?.error)], `${key}: ${what} -> ${r.text}`).toEqual([400, true]);
      };
      // the sample itself passes validation (otherwise the cases below prove nothing)
      const okRes = await send(o, { body: base });
      expect(['INVALID_BODY', 'INVALID_JSON'], `${key}: the valid sample was refused as invalid: ${okRes.text}`).not.toContain(okRes.json?.error);
      await bad('not JSON', { raw: 'this is {not json' });
      await bad('array instead of object', { body: [] });
      await bad('null', { body: null });
      await bad('a string', { body: 'text' });
      await bad('an extra field', { body: { ...base, injected: 1 } });
      const schema = z.toJSONSchema(o.body!, { io: 'input', unrepresentable: 'any' }) as { required?: string[]; properties?: Record<string, { type?: string }> };
      if (schema.required?.length) await bad('empty object', { body: {} });
      for (const f of schema.required ?? []) { const { [f]: _gone, ...rest } = base; await bad(`missing ${f}`, { body: rest }); }
      for (const [f, prop] of Object.entries(schema.properties ?? {})) await bad(`wrong type for ${f}`, { body: { ...base, [f]: wrong(prop) } });
    }
    expect(cases).toBeGreaterThan(150);
  });

  it('bounds from the schemas are enforced at the edge (one inside, one outside)', async () => {
    const o = (k: string) => OPS.find((x) => opKey(x) === k)!;
    const guess = o('post /v1/trees/:id/guess'), letters = o('post /v1/trees/:id/letters'), tree = o('post /v1/trees');
    const g = VALID_BODY['post /v1/trees/:id/guess'] as { answers: number[]; displayName: string };
    const code = async (op: Op, body: unknown) => (await send(op, { body })).json?.error;
    expect(await code(guess, { ...g, answers: g.answers.slice(3) })).toBe('INVALID_BODY');          // 7 answers (a quick tree has 8, the rest 10: the count per tree is checked when scored)
    expect(await code(guess, { ...g, answers: [...g.answers, 0] })).toBe('INVALID_BODY');           // 11 answers
    expect(await code(guess, { ...g, answers: g.answers.map(() => 4) })).toBe('INVALID_BODY');      // option 4
    expect(await code(guess, { ...g, answers: g.answers.map(() => -1) })).toBe('INVALID_BODY');
    expect(await code(guess, { ...g, displayName: 'x'.repeat(33) })).toBe('INVALID_BODY');
    expect(await code(guess, { ...g, displayName: '   ' })).toBe('INVALID_BODY');
    expect(await code(guess, { ...g, displayName: 'x'.repeat(32) })).not.toBe('INVALID_BODY');
    expect(await code(letters, { body: 'x'.repeat(501) })).toBe('INVALID_BODY');
    expect(await code(letters, { body: 'x'.repeat(500) })).not.toBe('INVALID_BODY');
    const t = VALID_BODY['post /v1/trees'] as { questions: unknown[] };
    expect(await code(tree, { ...(VALID_BODY['post /v1/trees'] as object), title: 'x'.repeat(33) })).toBe('INVALID_BODY');
    expect(await code(tree, { ...(VALID_BODY['post /v1/trees'] as object), topic: 'team' })).toBe('INVALID_BODY');   // team trees are a later feature
    expect(await code(tree, { ...(VALID_BODY['post /v1/trees'] as object), questions: t.questions.slice(1) })).toBe('INVALID_BODY');
    const tr = OPS.find((x) => opKey(x) === 'post /v1/me/transfers')!;
    expect(await code(tr, { toUserId: 3, amount: 51, key: 'transfer-key-1' })).toBe('INVALID_BODY');
    expect(await code(tr, { toUserId: 3, amount: 0, key: 'transfer-key-1' })).toBe('INVALID_BODY');
    expect(await code(tr, { toUserId: 3, amount: 1.5, key: 'transfer-key-1' })).toBe('INVALID_BODY');
    expect(await code(tr, { toUserId: 3, amount: 5, key: 'short' })).toBe('INVALID_BODY');
    expect(await code(tr, { toUserId: -3, amount: 5, key: 'transfer-key-1' })).toBe('INVALID_BODY');
    const promo = OPS.find((x) => opKey(x) === 'post /v1/me/promo')!;
    for (const c of ['abc', 'has space', 'x'.repeat(33), 'semi;colon', '']) expect(await code(promo, { code: c }), c).toBe('INVALID_BODY');
    const inv = OPS.find((x) => opKey(x) === 'post /v1/invoices')!;
    for (const i of ['PACK_5', 'a', 'x'.repeat(41), 'has-dash']) expect(await code(inv, { itemId: i }), i).toBe('INVALID_BODY');
    expect(await code(inv, { itemId: 'pack_5', treeId: 'not-a-uuid' })).toBe('INVALID_BODY');
  });
});

describe('path ids', () => {
  const BAD_INT = ['abc', '0', '-5', '1.5', '9'.repeat(30), '%20'];
  const BAD_UUID = ['abc', '123', 'zzzzzzzz-zzzz-zzzz-zzzz-zzzzzzzzzzzz', '00000000-0000-4000-8000-00000000000g', `${'0'.repeat(8)}-0000-4000-8000-000000000001x`];
  it('path ids that are malformed are refused with INVALID_ID on every operation', async () => {
    let cases = 0;
    for (const o of OPS.filter((x) => x.params)) {
      for (const [name, kind] of Object.entries(o.params!)) {
        let values = kind === 'uuid' ? BAD_UUID : BAD_INT;
        if (name === 'chatId') values = ['abc', '0', '1.5', '9'.repeat(30)];   // negative numbers are real group ids
        for (const v of values) {
          const r = await send(o, { path: { [name]: v }, ...(VALID_BODY[opKey(o)] !== undefined ? { body: VALID_BODY[opKey(o)] } : {}) });
          cases++;
          expect([r.status, r.json?.error], `${opKey(o)} ${name}=${v} -> ${r.text}`).toEqual([400, 'INVALID_ID']);
        }
      }
    }
    expect(cases).toBeGreaterThan(100);
  });
});

describe('query strings', () => {
  const Q: Record<string, string[]> = {
    'get /v1/invite': ['?code=', '?code=abc', '?code=AAAAAAAAAAAAAAAAA', '?code=bad-code1'],
    'get /v1/questions': ['?topic=zz', '?lang=xx', '?limit=0', '?limit=51', '?limit=abc', '?limit=1.5'],
    'get /v1/trees/:id/ornaments': ['?limit=0', '?limit=51', '?limit=x', '?offset=-1', '?offset=10001', '?offset=1.5'],
    'get /v1/leaderboard': ['', '?scope=zz', '?scope=day&limit=0', '?scope=day&limit=51', '?scope=day&limit=x', '?category=zz', '?period=zz', '?scope=day&category=points', '?category=points&limit=51', '?category=region&region=mars', '?category=points&region=buxoro', '?period=all&region=buxoro'],
    'get /v1/admin/appeals': ['?status=zz', '?limit=0', '?limit=101', '?limit=x'],
    'get /v1/me/transactions': ['?limit=0', '?limit=51', '?limit=x', '?cursor=0', '?cursor=x'],
    'get /v1/me/payments': ['?limit=0', '?limit=51', '?limit=x', '?cursor=0', '?cursor=x'],
    'get /v1/jobs': ['?limit=0', '?limit=51', '?limit=x', '?cursor=nope'],
    'get /internal/users/:id/card/jobs/:jobId': ['?key=short', '?key=' + 'x'.repeat(65), '?lang=xx', '?lang=UZ'],
    'get /internal/users/:id/marathon': ['', '?kind=all', '?kind=guesses&page=0', '?kind=guesses&page=11', '?kind=invites&page=x'],
  };
  it('query parameters out of range are refused with INVALID_QUERY', async () => {
    for (const [key, qs] of Object.entries(Q)) {
      const o = OPS.find((x) => opKey(x) === key)!;
      for (const q of qs) {
        const r = await send(o, { query: q, path: o.params ? { id: o.params['id'] === 'integer' ? '1' : '00000000-0000-4000-8000-000000000001' } : {} });
        expect([r.status, r.json?.error], `${key}${q}`).toEqual([400, 'INVALID_QUERY']);
      }
    }
    // every operation that declares a query schema has cases here
    expect(OPS.filter((o) => o.query).map(opKey).sort()).toEqual(Object.keys(Q).sort());
  });
  it('limits at the edge are accepted', async () => {
    const o = (k: string) => OPS.find((x) => opKey(x) === k)!;
    expect((await send(o('get /v1/questions'), { query: '?limit=50' })).status).toBe(200);
    expect((await send(o('get /v1/admin/appeals'), { query: '?limit=100&status=accepted' })).status).toBe(200);
    expect((await send(o('get /v1/leaderboard'), { query: '?scope=friends&limit=50' })).status).toBe(200);
  });
});
