// POST /v1/content-reports (ARCHA.29): users report an error in a question, a translation or a bot text.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CONTENT_REPORTS_PER_HOUR, ContentReportBody } from '../src/routes/content-reports.ts';
import { call, makeEnv, mkUser, reset, seedQuestions, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });

let u1: string, u2: string;
beforeEach(async () => {
  await reset(env);
  await env.admin`delete from core.rate_limit_counters`;
  await seedQuestions(env, 5);
  u1 = await mkUser(env, 1, 'One'); u2 = await mkUser(env, 2, 'Two');
});
const post = (token: string | undefined, body: unknown) => call(env, 'POST', '/v1/content-reports', { ...(token ? { token } : {}), body });
const q = { targetKind: 'question', questionId: 1, lang: 'ru', reason: 'typo' };
const rows = async () => env.admin`select reporter_id, target_kind, question_id, text_key, job_id, lang, reason, comment, status from core.content_reports order by id`;

describe('POST /v1/content-reports', () => {
  it('stores a question report for the caller, status new', async () => {
    const r = await post(u1, { ...q, comment: '  extra space  ' });
    expect(r.status).toBe(201);
    expect(r.json).toEqual({ id: expect.any(Number), created: true });
    expect(await rows()).toEqual([{ reporter_id: 1, target_kind: 'question', question_id: 1, text_key: null, job_id: null, lang: 'ru', reason: 'typo', comment: 'extra space', status: 'new' }]);
  });

  it('stores translation and bot_text reports', async () => {
    expect((await post(u1, { targetKind: 'translation', questionId: 2, lang: 'uz', reason: 'translation_error' })).json.created).toBe(true);
    expect((await post(u1, { targetKind: 'bot_text', textKey: 'welcome.title', lang: 'en', reason: 'wrong_meaning', comment: 'x'.repeat(500) })).json.created).toBe(true);
    expect((await rows()).map((r) => r.target_kind)).toEqual(['translation', 'bot_text']);
  });

  it('is idempotent per reporter and target: the same open report returns the same id', async () => {
    const a = await post(u1, q);
    const b = await post(u1, { ...q, reason: 'offensive', comment: 'second try' });
    expect(b.status).toBe(201);
    expect(b.json).toEqual({ id: a.json.id, created: false });
    expect(await rows()).toHaveLength(1);
    expect((await rows())[0]!.reason).toBe('typo');
    // another reporter, another language and another kind are separate reports
    expect((await post(u2, q)).json.created).toBe(true);
    expect((await post(u1, { ...q, lang: 'en' })).json.created).toBe(true);
    expect((await post(u1, { ...q, targetKind: 'translation' })).json.created).toBe(true);
    // once the report is fixed a new one can be filed
    await env.admin`update core.content_reports set status = 'fixed' where id = ${a.json.id}`;
    const c = await post(u1, q);
    expect(c.json.created).toBe(true);
    expect(c.json.id).not.toBe(a.json.id);
  });

  it('refuses a question that does not exist', async () => {
    const r = await post(u1, { ...q, questionId: 99999 });
    expect(r.status).toBe(404);
    expect(r.json).toEqual({ error: 'NOT_FOUND' });
    expect(await rows()).toHaveLength(0);
  });

  it('needs a session and refuses banned users', async () => {
    expect((await post(undefined, q)).status).toBe(401);
    expect((await post('garbage', q)).status).toBe(401);
    await env.admin`update core.users set banned_at = now() where id = 1`;
    expect((await post(u1, q)).json).toEqual({ error: 'BANNED' });
    expect(await rows()).toHaveLength(0);
  });

  it('is rate limited per user (own budget per hour), the budget is not shared with other users', async () => {
    await env.admin`insert into core.rate_limit_counters(key, window_start, count) values ('cr:1', to_timestamp(floor(extract(epoch from now()) / 3600) * 3600), ${CONTENT_REPORTS_PER_HOUR})`;
    const r = await post(u1, q);
    expect(r.status).toBe(429);
    expect(r.json).toEqual({ error: 'RATE_LIMITED' });
    expect(await rows()).toHaveLength(0);
    expect((await post(u2, q)).status).toBe(201);
  });

  it('counts every call against the budget, the first 20 pass and the 21st does not', async () => {
    const results: number[] = [];
    for (let i = 0; i <= CONTENT_REPORTS_PER_HOUR; i++) results.push((await post(u1, { ...q, questionId: (i % 5) + 1, lang: i < 5 ? 'ru' : i < 10 ? 'en' : 'uz', targetKind: i < 15 ? 'question' : 'translation' })).status);
    expect(results.filter((s) => s === 201)).toHaveLength(CONTENT_REPORTS_PER_HOUR);
    expect(results.at(-1)).toBe(429);
  });
});

describe('job reports (the result of the caller\'s own AI job)', () => {
  const mkJob = async (uid: number) => (await env.admin`insert into jobs.jobs(user_id, kind, params, state, idempotency_key) values (${uid}, 'poem', '{}'::jsonb, 'done', ${`k-${uid}-${Math.random()}`}) returning id`)[0]!['id'] as string;
  const jr = (jobId: string, extra: object = {}) => ({ targetKind: 'job', jobId, lang: 'uz', reason: 'offensive', ...extra });

  it('stores a report for the owner of the job; the same open report is idempotent', async () => {
    const job = await mkJob(1);
    const a = await post(u1, jr(job, { comment: 'bad words' }));
    expect(a).toMatchObject({ status: 201, json: { created: true } });
    expect(await rows()).toEqual([{ reporter_id: 1, target_kind: 'job', question_id: null, text_key: null, job_id: job, lang: 'uz', reason: 'offensive', comment: 'bad words', status: 'new' }]);
    expect((await post(u1, jr(job, { reason: 'other' }))).json).toEqual({ id: a.json.id, created: false });
    expect(await rows()).toHaveLength(1);
    expect((await post(u1, jr(await mkJob(1)))).json.created).toBe(true); // another job is another target
  });

  it('answers 404 for another person\'s job and for an unknown job, and stores nothing', async () => {
    const theirs = await mkJob(2);
    expect(await post(u1, jr(theirs))).toMatchObject({ status: 404, json: { error: 'NOT_FOUND' } });
    expect((await post(u1, jr('6f1b2d3e-1111-4222-8333-444455556666'))).status).toBe(404);
    expect(await rows()).toHaveLength(0);
  });

  it('is visible to the admin list and the digest with the job id', async () => {
    const job = await mkJob(1);
    await post(u1, jr(job));
    const [r] = await env.admin`select id, target_kind, job_id from core.content_reports where status = 'new'`;
    expect(r).toMatchObject({ target_kind: 'job', job_id: job });
  });
});

describe('ContentReportBody (negative cases)', () => {
  const bad: [string, unknown][] = [
    ['unknown targetKind', { ...q, targetKind: 'user' }],
    ['question without questionId', { targetKind: 'question', lang: 'ru', reason: 'typo' }],
    ['translation without questionId', { targetKind: 'translation', lang: 'ru', reason: 'typo' }],
    ['question with textKey', { ...q, textKey: 'a.b' }],
    ['bot_text without textKey', { targetKind: 'bot_text', lang: 'ru', reason: 'typo' }],
    ['bot_text with questionId', { targetKind: 'bot_text', textKey: 'a.b', questionId: 1, lang: 'ru', reason: 'typo' }],
    ['bad textKey', { targetKind: 'bot_text', textKey: 'Bad Key!', lang: 'ru', reason: 'typo' }],
    ['empty textKey', { targetKind: 'bot_text', textKey: '', lang: 'ru', reason: 'typo' }],
    ['101-char textKey', { targetKind: 'bot_text', textKey: 'a'.repeat(101), lang: 'ru', reason: 'typo' }],
    ['unknown lang', { ...q, lang: 'de' }],
    ['missing lang', { targetKind: 'question', questionId: 1, reason: 'typo' }],
    ['unknown reason', { ...q, reason: 'spam' }],
    ['501-char comment', { ...q, comment: 'x'.repeat(501) }],
    ['questionId zero', { ...q, questionId: 0 }],
    ['questionId float', { ...q, questionId: 1.5 }],
    ['questionId string', { ...q, questionId: '1' }],
    ['questionId above int4', { ...q, questionId: 2_147_483_648 }],
    ['extra field', { ...q, reporterId: 2 }],
    ['job without jobId', { targetKind: 'job', lang: 'ru', reason: 'typo' }],
    ['job with questionId', { targetKind: 'job', jobId: '6f1b2d3e-1111-4222-8333-444455556666', questionId: 1, lang: 'ru', reason: 'typo' }],
    ['job with textKey', { targetKind: 'job', jobId: '6f1b2d3e-1111-4222-8333-444455556666', textKey: 'a.b', lang: 'ru', reason: 'typo' }],
    ['job with a non-uuid jobId', { targetKind: 'job', jobId: '123', lang: 'ru', reason: 'typo' }],
    ['question with jobId', { ...q, jobId: '6f1b2d3e-1111-4222-8333-444455556666' }],
    ['bot_text with jobId', { targetKind: 'bot_text', textKey: 'a.b', jobId: '6f1b2d3e-1111-4222-8333-444455556666', lang: 'ru', reason: 'typo' }],
  ];
  it.each(bad)('schema rejects %s', (_n, body) => expect(ContentReportBody.safeParse(body).success).toBe(false));
  it.each(bad)('API answers 400 INVALID_BODY for %s and stores nothing', async (_n, body) => {
    const r = await post(u1, body);
    expect(r.status).toBe(400);
    expect(r.json).toEqual({ error: 'INVALID_BODY' });
    expect(await rows()).toHaveLength(0);
  });
  it('accepts a 500-char comment and a 100-char textKey', () => {
    expect(ContentReportBody.safeParse({ ...q, comment: 'x'.repeat(500) }).success).toBe(true);
    expect(ContentReportBody.safeParse({ targetKind: 'bot_text', textKey: 'a'.repeat(100), lang: 'en', reason: 'other' }).success).toBe(true);
  });
  it('the reporter always comes from the session, never from the body', async () => {
    await post(u1, q);
    expect((await rows())[0]!.reporter_id).toBe(1);
  });
});

describe('races', () => {
  it('ten parallel identical reports create exactly one row and the same id', async () => {
    const rs = await Promise.all(Array.from({ length: 10 }, () => post(u1, q)));
    expect(rs.every((r) => r.status === 201)).toBe(true);
    expect(new Set(rs.map((r) => r.json.id)).size).toBe(1);
    expect(rs.filter((r) => r.json.created)).toHaveLength(1);
    expect(await rows()).toHaveLength(1);
  });
});
