// POST /v1/jobs + GET /v1/jobs/:id (ARCHA.28): price from the ledger, jobs.enqueue, idempotency, refund when the job cannot be created, owner-only reads.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ParamSchemas } from '../../worker/src/params.ts';
import { JOBS_PER_HOUR, JOB_ITEM, JobParams } from '../src/routes/jobs.ts';
import { call, makeEnv, mkUser, reset, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
let a: string, b: string;
beforeEach(async () => {
  await reset(env);
  await env.admin`truncate jobs.jobs cascade`;
  a = await mkUser(env, 1, 'Alisher'); b = await mkUser(env, 2, 'Attacker');
});
const post = (token: string | undefined, body: unknown) => call(env, 'POST', '/v1/jobs', { ...(token ? { token } : {}), body });
const image = (key = 'key-image-0001', prompt = 'a snowy tree') => ({ kind: 'ai_image', params: { prompt }, idempotencyKey: key });
const poem = (key = 'key-poem-00001') => ({ kind: 'poem', params: { prompt: 'about friends', language: 'uz' }, idempotencyKey: key });
const jobs = async () => env.admin`select user_id, kind, params, state, idempotency_key, spend_key from jobs.jobs order by created_at`;

describe('POST /v1/jobs', () => {
  it('decision 94: a kind the worker has no key for is refused before anything is charged, queued or counted; the availability list says so', async () => {
    await env.admin`update jobs.kind_availability set available = false where kind = 'ai_image'`;
    const r = await post(a, image());
    expect(r.status).toBe(409);
    expect(r.json).toMatchObject({ error: 'KIND_UNAVAILABLE' });
    expect(env.ledger.spends).toEqual([]);
    expect(await jobs()).toEqual([]);
    const av = await call(env, 'GET', '/v1/jobs/availability', { token: a });
    expect(av.status).toBe(200);
    expect(av.json).toEqual({ kinds: { poem: true, ai_image: false, ai_video: true, greeting_video: true } });
  });

  it('decision 94: when the key is added and the worker reports it, the kind starts to take jobs with no code change', async () => {
    await env.admin`update jobs.kind_availability set available = false where kind = 'ai_image'`;
    expect((await post(a, image('key-image-off1'))).status).toBe(409);
    await env.admin`update jobs.kind_availability set available = true where kind = 'ai_image'`;
    expect((await post(a, image('key-image-on-01'))).status).toBe(202);
  });

  it('a paid job: the ledger charges the caller for the right item under the job key, then the job is queued with that key as its spend key', async () => {
    const r = await post(a, image());
    expect(r.status).toBe(202);
    expect(r.json).toEqual({ jobId: expect.stringMatching(/^[0-9a-f-]{36}$/), created: true, charged: 3 });
    expect(env.ledger.spends).toEqual([{ userId: 1, itemId: 'ai_image', idempotencyKey: 'job:1:key-image-0001' }]);
    expect(await jobs()).toEqual([{ user_id: 1, kind: 'ai_image', params: { prompt: 'a snowy tree' }, state: 'queued', idempotency_key: 'job:1:key-image-0001', spend_key: 'job:1:key-image-0001' }]);
  });

  it('each kind pays its own ledger item; a poem has no price and never calls the ledger (spend_key stays null)', async () => {
    await post(a, { kind: 'ai_video', params: { prompt: 'fireworks' }, idempotencyKey: 'key-video-0001' });
    await post(a, { kind: 'greeting_video', params: { name: 'Dilnoza', recipientKind: 'friend', language: 'uz' }, idempotencyKey: 'key-greet-0001' });
    expect(env.ledger.spends.map((s) => s.itemId)).toEqual(['ai_video', 'video_greeting']);
    const p = await post(a, poem());
    expect([p.status, p.json.charged]).toEqual([202, 0]);
    expect(env.ledger.spends).toHaveLength(2);
    expect((await jobs()).map((j) => [j.kind, j.spend_key !== null])).toEqual([['ai_video', true], ['greeting_video', true], ['poem', false]]);
    expect(JOB_ITEM).toEqual({ poem: null, ai_image: 'ai_image', ai_video: 'ai_video', greeting_video: 'video_greeting' });
  });

  it('a retry with the same key returns the same job, created=false, and is not charged again', async () => {
    // like the real ledger: a key seen before is a duplicate and charges nothing
    const spend = env.ledger.spend.bind(env.ledger);
    const seen = new Set<string>();
    env.ledger.spend = async (req) => { const dup = seen.has(req.idempotencyKey); seen.add(req.idempotencyKey); return dup ? { charged: 3, balance: 17, duplicate: true } : spend(req); };
    const first = await post(a, image());
    const again = await post(a, image());
    env.ledger.spend = spend;
    expect(again.status).toBe(202);
    expect(again.json).toEqual({ jobId: first.json.jobId, created: false, charged: 0 });
    expect(await jobs()).toHaveLength(1);
    expect(env.ledger.spends.map((x) => x.idempotencyKey)).toEqual(['job:1:key-image-0001']);
  });

  it('the same key of two different people is two different jobs (the key carries the user id)', async () => {
    const x = await post(a, poem('shared-key-0001'));
    const y = await post(b, poem('shared-key-0001'));
    expect(x.json.jobId).not.toBe(y.json.jobId);
    expect((await jobs()).map((j) => j.user_id)).toEqual([1, 2]);
  });

  it('the same key under another kind is refused: 409 JOB_KEY_REUSED and no second job', async () => {
    await post(a, poem('mixed-key-0001'));
    const r = await post(a, { ...image('mixed-key-0001') });
    // the ledger is asked first; its answer for a key used by another item is KEY_REUSED (the fake ledger accepts, so the database answers instead)
    expect([r.status, r.json]).toEqual([409, { error: 'JOB_KEY_REUSED' }]);
    expect(await jobs()).toHaveLength(1);
  });

  it('refuses without enough points: 409 INSUFFICIENT_POINTS and no job is created', async () => {
    env.ledger.spendError = { status: 409, code: 'INSUFFICIENT_POINTS' };
    const r = await post(a, image());
    expect([r.status, r.json]).toEqual([409, { error: 'INSUFFICIENT_POINTS' }]);
    expect(await jobs()).toHaveLength(0);
    expect(env.ledger.refunds).toHaveLength(0);
  });

  it('a ledger that reports KEY_REUSED is 409 JOB_KEY_REUSED; any other ledger failure is 502 PAYMENT_UNAVAILABLE and creates no job', async () => {
    env.ledger.spendError = { status: 409, code: 'KEY_REUSED' };
    expect((await post(a, image())).json).toEqual({ error: 'JOB_KEY_REUSED' });
    env.ledger.spendError = { status: 404, code: 'UNKNOWN_ITEM' };
    expect((await post(a, image('key-image-0002'))).json).toEqual({ error: 'PAYMENT_UNAVAILABLE' });
    env.ledger.spendError = null; env.ledger.fail = true;
    const r = await post(a, image('key-image-0003'));
    expect([r.status, r.json]).toEqual([502, { error: 'PAYMENT_UNAVAILABLE' }]);
    expect(r.text).not.toMatch(/secret-ish|12345/);
    expect(await jobs()).toHaveLength(0);
  });

  it('when the job cannot be created after a fresh charge, the charge is given back under the same key', async () => {
    // simulate the database refusing the insert: another job already holds the key under another kind (the fake ledger does not notice)
    await post(a, poem('refund-key-0001'));
    env.ledger.refunds = []; env.ledger.spends = [];
    const r = await post(a, { kind: 'ai_video', params: { prompt: 'x' }, idempotencyKey: 'refund-key-0001' });
    expect(r.status).toBe(409);
    expect(env.ledger.spends).toHaveLength(1);
    expect(env.ledger.refunds).toEqual([{ userId: 1, idempotencyKey: 'job:1:refund-key-0001' }]);
  });

  it('a duplicate spend (a retry whose job already exists) is never refunded when the enqueue fails', async () => {
    await post(a, image('dup-key-00001'));
    env.ledger.refunds = [];
    const spend = env.ledger.spend.bind(env.ledger);
    env.ledger.spend = async (req) => ({ ...(await spend(req)), duplicate: true });
    await env.admin`alter table jobs.jobs rename to jobs_off`;   // enqueue now fails with a database error
    try { expect((await post(a, image('dup-key-00001'))).status).toBe(500); } finally { await env.admin`alter table jobs.jobs_off rename to jobs`; env.ledger.spend = spend; }
    expect(env.ledger.refunds).toEqual([]);
  });

  it('is limited to JOBS_PER_HOUR per person; the budget is not shared with another person', async () => {
    await env.admin`delete from core.rate_limit_counters`;
    for (let i = 0; i < JOBS_PER_HOUR; i++) expect((await post(a, poem(`bulk-key-${String(i).padStart(4, '0')}`))).status, String(i)).toBe(202);
    const over = await post(a, poem('bulk-key-9999'));
    expect([over.status, over.json]).toEqual([429, { error: 'RATE_LIMITED' }]);
    expect((await post(b, poem('bulk-key-0000'))).status).toBe(202);
    expect(await jobs()).toHaveLength(JOBS_PER_HOUR + 1);
  });

  it('validates kind, params and key; the client cannot choose a file path, an id, a price or another user', async () => {
    const bad: unknown[] = [
      { ...image(), kind: 'ai_audio' }, { ...image(), params: {} }, { ...image(), params: { prompt: '' } }, { ...image(), params: { prompt: 'x'.repeat(501) } },
      { ...image(), params: { prompt: 'ok', inputPath: '/etc/passwd' } }, { ...image(), params: { prompt: 'ok', inputPath: '../../secret.png' } },
      { ...image(), params: { prompt: 'bad\u0000control' } }, { ...poem(), params: { prompt: 'x', language: 'de' } },
      { kind: 'greeting_video', params: { name: '../etc', recipientKind: 'friend', language: 'uz' }, idempotencyKey: 'key-greet-0002' },
      { kind: 'greeting_video', params: { name: 'Ali', recipientKind: 'boss', language: 'uz' }, idempotencyKey: 'key-greet-0002' },
      { ...image(), idempotencyKey: 'short' }, { ...image(), idempotencyKey: 'has space in it' }, { ...image(), idempotencyKey: 'x'.repeat(65) }, { kind: 'poem', params: poem().params },
      { ...image(), userId: 2 }, { ...image(), id: '00000000-0000-4000-8000-000000000001' }, { ...image(), price: 0 }, { ...image(), spendKey: 'job:2:x' },
    ];
    for (const body of bad) { const r = await post(a, body); expect([r.status, r.json.error], JSON.stringify(body)).toEqual([400, 'INVALID_BODY']); }
    expect(await jobs()).toHaveLength(0);
    expect(env.ledger.spends).toHaveLength(0);   // nothing was charged for a request that is refused
    expect((await call(env, 'POST', '/v1/jobs', { token: a, raw: 'not json' })).json).toEqual({ error: 'INVALID_JSON' });
  });

  it('accepts Kazakh and Tajik as the language of a poem and a greeting; any other language is still refused', async () => {
    expect((await post(a, { kind: 'poem', params: { prompt: 'x', language: 'kk' }, idempotencyKey: 'key-lang-0001' })).status).toBe(202);
    expect((await post(a, { kind: 'greeting_video', params: { name: 'Ali', recipientKind: 'friend', language: 'tg' }, idempotencyKey: 'key-lang-0002' })).status).toBe(202);
    expect((await post(a, { kind: 'poem', params: { prompt: 'x', language: 'de' }, idempotencyKey: 'key-lang-0003' })).status).toBe(400);
  });

  it('trims the prompt before it is stored and accepts a name with an apostrophe', async () => {
    await post(a, { kind: 'poem', params: { prompt: '   spaced   ', language: 'ru' }, idempotencyKey: 'key-trim-0001' });
    await post(a, { kind: 'greeting_video', params: { name: "O'tkir", recipientKind: 'teacher', language: 'en' }, idempotencyKey: 'key-trim-0002' });
    expect((await jobs()).map((j) => j.params)).toEqual([{ prompt: 'spaced', language: 'ru' }, { name: "O'tkir", recipientKind: 'teacher', language: 'en' }]);
  });

  it('needs a session', async () => {
    expect((await post(undefined, poem())).status).toBe(401);
  });

  it('the client schemas agree with the worker\'s on a table of samples, except that the client cannot send inputPath', () => {
    const samples: [keyof typeof JobParams, unknown][] = [
      ['poem', { prompt: 'x', language: 'uz' }], ['poem', { prompt: ' ', language: 'uz' }], ['poem', { prompt: 'x', language: 'tg' }], ['poem', { prompt: 'x' }],
      ['ai_image', { prompt: 'x' }], ['ai_image', { prompt: 'x'.repeat(501) }], ['ai_image', { prompt: 'x', extra: 1 }], ['ai_video', { prompt: 'a\u0007b' }], ['ai_video', {}],
      ['greeting_video', { name: 'Ali', recipientKind: 'family', language: 'ru' }], ['greeting_video', { name: '1Ali', recipientKind: 'family', language: 'ru' }],
      ['greeting_video', { name: 'Ali/..', recipientKind: 'family', language: 'ru' }], ['greeting_video', { name: 'Ali', recipientKind: 'x', language: 'ru' }],
      ['greeting_video', { name: 'A'.repeat(33), recipientKind: 'friend', language: 'en' }],
    ];
    for (const [k, v] of samples) expect(JobParams[k].safeParse(v).success, `${k} ${JSON.stringify(v)}`).toBe(ParamSchemas[k].safeParse(v).success);
    expect(ParamSchemas.ai_image.safeParse({ prompt: 'x', inputPath: 'a.png' }).success).toBe(true);
    expect(JobParams.ai_image.safeParse({ prompt: 'x', inputPath: 'a.png' }).success).toBe(false);
  });
});

describe('GET /v1/jobs/:id', () => {
  it('the owner sees the state: queued, then done with the poem text, or a file flag; no params, path, cost or error text', async () => {
    const created = (await post(a, poem())).json.jobId as string;
    expect((await call(env, 'GET', `/v1/jobs/${created}`, { token: a })).json).toEqual({ id: created, kind: 'poem', state: 'queued', createdAt: expect.any(String), finishedAt: null, text: null, hasFile: false, refunded: false });
    await env.admin`update jobs.jobs set state = 'done', finished_at = now(), result = '{"text":"a short poem","renderMs":12}'::jsonb where id = ${created}`;
    const done = await call(env, 'GET', `/v1/jobs/${created}`, { token: a });
    expect(done.json).toMatchObject({ state: 'done', text: 'a short poem', hasFile: false, refunded: false, finishedAt: expect.any(String) });
    expect(done.text).not.toMatch(/renderMs|params|prompt|about friends/);

    const img = (await post(a, image())).json.jobId as string;
    await env.admin`update jobs.jobs set state = 'done', finished_at = now(), result = '{"file":"jobs/secret/path.png","bytes":5}'::jsonb where id = ${img}`;
    const f = await call(env, 'GET', `/v1/jobs/${img}`, { token: a });
    expect(f.json).toMatchObject({ kind: 'ai_image', state: 'done', text: null, hasFile: true });
    expect(f.text).not.toContain('secret/path');
  });

  it('a failed paid job says refunded=true, hides the error text; a failed free one says refunded=false', async () => {
    const paid = (await post(a, image())).json.jobId as string;
    const free = (await post(a, poem())).json.jobId as string;
    await env.admin`update jobs.jobs set state = 'failed', finished_at = now(), error = 'provider key sk-live-123 rejected' where id in (${paid}, ${free})`;
    const p = await call(env, 'GET', `/v1/jobs/${paid}`, { token: a });
    expect(p.json).toMatchObject({ state: 'failed', refunded: true, text: null });
    expect(p.text).not.toContain('sk-live');
    expect((await call(env, 'GET', `/v1/jobs/${free}`, { token: a })).json).toMatchObject({ state: 'failed', refunded: false });
  });

  it('another person\'s job and a missing job both answer 404 NOT_FOUND; a malformed id is 400', async () => {
    const id = (await post(a, poem())).json.jobId as string;
    expect((await call(env, 'GET', `/v1/jobs/${id}`, { token: b })).json).toEqual({ error: 'NOT_FOUND' });
    expect((await call(env, 'GET', '/v1/jobs/00000000-0000-4000-8000-000000000009', { token: a })).json).toEqual({ error: 'NOT_FOUND' });
    expect((await call(env, 'GET', '/v1/jobs/not-a-uuid', { token: a })).json).toEqual({ error: 'INVALID_ID' });
    expect((await call(env, 'GET', `/v1/jobs/${id}`)).status).toBe(401);
  });

  it('the API role has no table access to jobs: only the two functions', async () => {
    await expect(env.core`select * from jobs.jobs`).rejects.toThrow(/permission denied/);
    await expect(env.core`update jobs.jobs set state = 'done'`).rejects.toThrow(/permission denied/);
  });
});
