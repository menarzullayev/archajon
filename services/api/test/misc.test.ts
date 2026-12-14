import { createHmac } from 'node:crypto';
import { serve } from '@hono/node-server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, MAX_BODY_BYTES } from '../src/app.ts';
import { connect } from '../src/db.ts';
import { HttpLedgerClient } from '../src/ledger-client.ts';
import { BOT_TOKEN, SESSION_KEY, call, initDataFor, makeEnv, mkUser, reset, type Env } from './helpers.ts';
import { inject } from 'vitest';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); });

describe('health, errors, limits', () => {
  it('GET /health is public and reports the db', async () => {
    expect(await call(env, 'GET', '/health')).toMatchObject({ status: 200, json: { ok: true, db: 'up' } });
  });

  it('GET /health reports 503 when the database is unreachable', async () => {
    const dead = connect(inject('coreUrl').replace(/:\d+\//, ':1/'));
    const app = createApp({ sql: dead, config: env.config, ledger: env.ledger, now: Date.now });
    const res = await app.request('/health');
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, db: 'down' });
    await dead.end();
  });

  it('rejects bodies over 64 KB with 413, both by content-length and when streamed', async () => {
    const big = JSON.stringify({ initData: 'x'.repeat(MAX_BODY_BYTES) });
    const r = await call(env, 'POST', '/v1/auth', { raw: big });
    expect(r).toMatchObject({ status: 413, json: { error: 'PAYLOAD_TOO_LARGE' } });
    const t = await mkUser(env, 1);
    expect((await call(env, 'POST', '/v1/trees', { token: t, raw: JSON.stringify({ title: 'x'.repeat(MAX_BODY_BYTES) }) })).status).toBe(413);
    const res = await env.app.request('/v1/auth', { method: 'POST', headers: { 'content-type': 'application/json' }, body: new Blob(['{"initData":"', 'x'.repeat(MAX_BODY_BYTES), '"}']).stream(), duplex: 'half' } as RequestInit);
    expect(res.status).toBe(413);
  });

  it('answers invalid JSON, unknown routes and wrong methods with JSON errors', async () => {
    expect((await call(env, 'POST', '/v1/auth', { raw: '{oops' })).json).toEqual({ error: 'INVALID_JSON' });
    expect((await call(env, 'GET', '/nope')).json).toEqual({ error: 'NOT_FOUND' });
    expect((await call(env, 'DELETE', '/v1/me', { token: await mkUser(env, 1) })).status).toBe(404);
  });

  it('turns internal failures into a bare 500 without stack traces or messages', async () => {
    const broken = connect(inject('coreUrl'));
    const app = createApp({ sql: broken, config: env.config, ledger: env.ledger, now: () => env.clock.ms });
    const t = await mkUser(env, 1);
    await broken.end();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await app.request('/v1/me', { headers: { authorization: `Bearer ${t}` } });
    const text = await res.text();
    const logged = JSON.stringify(spy.mock.calls);
    spy.mockRestore();
    expect(res.status).toBe(500);
    expect(JSON.parse(text)).toEqual({ error: 'INTERNAL' });
    expect(text).not.toMatch(/stack| at |node_modules|postgres/i);
    expect(logged).not.toContain(t);
  });
});

describe('secrets are never logged', () => {
  it('no console output contains initData, tokens or the bot token across success, failure and ledger errors', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    try {
      const user = { id: 9001, first_name: 'Logtest' };
      const good = initDataFor(env, user);
      const tampered = good.replace(/hash=./, 'hash=0');
      const expired = initDataFor(env, user, { authDate: 1 });
      env.ledger.fail = true;
      const r = await call(env, 'POST', '/v1/auth', { body: { initData: good, startParam: 'tree_6f1b2d3e-1111-4222-8333-444455556666' } });
      await call(env, 'POST', '/v1/auth', { body: { initData: tampered } });
      await call(env, 'POST', '/v1/auth', { body: { initData: expired } });
      await call(env, 'GET', '/v1/me', { token: 'bad.token' });
      await call(env, 'GET', '/v1/me', { token: r.json.token });
      const out = JSON.stringify(spies.flatMap((s) => s.mock.calls));
      for (const secret of [good, tampered, expired, r.json.token as string, BOT_TOKEN, SESSION_KEY, env.config.INTERNAL_HMAC_KEY, 'bad.token', 'Logtest']) {
        expect(out).not.toContain(secret);
      }
    } finally { spies.forEach((s) => s.mockRestore()); }
  });
});

describe('database role', () => {
  it('runs as non-superuser archajon_core, confined to schema core', async () => {
    const [me] = await env.core`select current_user as u, (select rolsuper from pg_roles where rolname = current_user) as su`;
    expect(me).toEqual({ u: 'archajon_core', su: false });
    await expect(env.core`select 1 from ledger.accounts limit 1`).rejects.toMatchObject({ code: '42501' });
    await expect(env.core`select 1 from jobs.jobs limit 1`).rejects.toMatchObject({ code: '42501' });
  });
});

describe('HttpLedgerClient', () => {
  it('signs `${timestamp}.${rawBody}` with INTERNAL_HMAC_KEY and posts to /v1/referrals', async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    const fake = (async (url: string, init: RequestInit) => { seen = { url, init }; return new Response('{}', { status: 200 }); }) as unknown as typeof fetch;
    const c = new HttpLedgerClient('http://127.0.0.1:8031', 'k-internal-key-123456', () => 1_800_000_000_000, fake);
    await c.creditReferral({ referrerId: 5, newUserId: 6 });
    const h = seen!.init.headers as Record<string, string>;
    const raw = seen!.init.body as string;
    expect(seen!.url).toBe('http://127.0.0.1:8031/v1/referrals');
    expect(JSON.parse(raw)).toEqual({ referrerId: 5, newUserId: 6, idempotencyKey: 'ref:5:6' });
    expect(h['X-Internal-Timestamp']).toBe('1800000000');
    expect(h['X-Internal-Signature']).toBe(createHmac('sha256', 'k-internal-key-123456').update(`1800000000.${raw}`).digest('hex'));
  });

  it('createInvoice signs the body, posts to /v1/invoices and validates the answer; 4xx codes become LedgerError, 5xx and junk a plain Error', async () => {
    const good = { invoiceId: '11111111-2222-4333-8444-555555555555', link: 'https://t.me/$x', stars: 35, expiresAt: '2030-01-01T00:00:00Z' };
    let seen: { url: string; init: RequestInit } | undefined;
    const mk = (res: () => Response) => new HttpLedgerClient('http://127.0.0.1:8031', 'k-internal-key-123456', () => 1_800_000_000_000, (async (url: string, init: RequestInit) => { seen = { url, init }; return res(); }) as unknown as typeof fetch);
    expect(await mk(() => new Response(JSON.stringify(good), { status: 201 })).createInvoice({ userId: 5, itemId: 'pack_10', lang: 'uz' })).toEqual(good);
    const raw = seen!.init.body as string;
    expect(seen!.url).toBe('http://127.0.0.1:8031/v1/invoices');
    expect((seen!.init.headers as Record<string, string>)['X-Internal-Signature']).toBe(createHmac('sha256', 'k-internal-key-123456').update(`1800000000.${raw}`).digest('hex'));
    await expect(mk(() => new Response('{"error":"UNKNOWN_ITEM"}', { status: 404 })).createInvoice({ userId: 5, itemId: 'x1', lang: 'uz' })).rejects.toMatchObject({ name: 'LedgerError', status: 404, code: 'UNKNOWN_ITEM' });
    await expect(mk(() => new Response('{"error":"INTERNAL"}', { status: 500 })).createInvoice({ userId: 5, itemId: 'x1', lang: 'uz' })).rejects.not.toMatchObject({ name: 'LedgerError' });
    await expect(mk(() => new Response('{"link":"not a url"}', { status: 201 })).createInvoice({ userId: 5, itemId: 'x1', lang: 'uz' })).rejects.toThrow();
  });

  it('throws on a non-2xx answer', async () => {
    const fake = (async () => new Response('no', { status: 500 })) as unknown as typeof fetch;
    await expect(new HttpLedgerClient('http://127.0.0.1:1', 'k-internal-key-123456', Date.now, fake).creditReferral({ referrerId: 1, newUserId: 2 })).rejects.toThrow();
  });
});

describe('real HTTP server', () => {
  it('serves the app on 127.0.0.1 and logs in end to end', async () => {
    const server = serve({ fetch: env.app.fetch, hostname: '127.0.0.1', port: 0 });
    await new Promise((r) => server.once('listening', r));
    const { port } = server.address() as { port: number };
    try {
      expect(await (await fetch(`http://127.0.0.1:${port}/health`)).json()).toEqual({ ok: true, db: 'up' });
      const a = await fetch(`http://127.0.0.1:${port}/v1/auth`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ initData: initDataFor(env, { id: 55, first_name: 'Net' }) }) });
      const j = (await a.json()) as { token: string };
      const me = await fetch(`http://127.0.0.1:${port}/v1/me`, { headers: { authorization: `Bearer ${j.token}` } });
      expect(((await me.json()) as { id: number }).id).toBe(55);
    } finally { server.close(); }
  });
});
