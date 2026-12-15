// API-GAPS #16: GET /v1/jobs (own jobs, keyset pages) and GET /v1/jobs/:id/file (the finished image or video of an own job).
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, makeEnv, mkUser, reset, type Env } from './helpers.ts';

const media = mkdtempSync(join(tmpdir(), 'archajon-jobfile-media-'));
mkdirSync(join(media, 'out'));
let env: Env; let bare: Env;
beforeAll(async () => { env = await makeEnv({ MEDIA_DIR: media }); bare = await makeEnv(); });
afterAll(async () => { await env.close(); await bare.close(); });
let a: string, b: string;
beforeEach(async () => {
  await reset(env);
  await env.admin`truncate jobs.jobs, jobs.erased_users cascade`;
  a = await mkUser(env, 1, 'Alisher'); b = await mkUser(env, 2, 'Other');
});
const mk = async (user: number, kind: string, state: string, result: unknown = null, spend: string | null = null, error: string | null = null): Promise<string> =>
  (await env.admin<{ id: string }[]>`insert into jobs.jobs(user_id, kind, params, idempotency_key, state, result, spend_key, error, finished_at)
    values (${user}, ${kind}, '{}'::jsonb, ${spend ?? `k-${Math.random()}`}, ${state}, ${result === null ? null : env.admin.json(result as never)}, ${spend}, ${error}, ${state === 'done' || state === 'failed' ? env.admin`now()` : null}) returning id`)[0]!.id;
const file = (id: string, ext = 'png') => { writeFileSync(join(media, 'out', `${id}.${ext}`), 'FILEBYTES'); return `out/${id}.${ext}`; };

describe('GET /v1/jobs', () => {
  it('is empty for a person with no jobs and lists only the caller\'s own, newest first, with the file and refund flags', async () => {
    expect((await call(env, 'GET', '/v1/jobs', { token: a })).json).toEqual({ jobs: [], nextCursor: null });
    const j1 = await mk(1, 'poem', 'done', { text: 'p' });
    const j2 = await mk(1, 'ai_image', 'done', { file: 'out/x.png' });
    const j3 = await mk(1, 'ai_video', 'failed', null, 'job:1:key-0001');
    await mk(2, 'poem', 'done', { text: 'someone else' });
    const r = await call(env, 'GET', '/v1/jobs', { token: a });
    expect(r.json.jobs.map((j: { id: string }) => j.id)).toEqual([j3, j2, j1]);
    expect(r.json.jobs.map((j: { hasFile: boolean; refunded: boolean }) => [j.hasFile, j.refunded])).toEqual([[false, true], [true, false], [false, false]]);
    expect(r.text).not.toContain('someone else');
    expect(r.text).not.toMatch(/params|spend|result|"text"/);   // nothing but the flags: no prompt, no key, no text
  });

  it('pages by cursor without gaps or repeats, even when a job arrives between two pages', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push(await mk(1, 'poem', 'done', { text: String(i) }));
    const p1 = (await call(env, 'GET', '/v1/jobs?limit=2', { token: a })).json;
    expect([p1.jobs.length, p1.nextCursor]).toEqual([2, p1.jobs[1].id]);
    await mk(1, 'poem', 'queued');   // newer than everything: the next page must not shift
    const p2 = (await call(env, 'GET', `/v1/jobs?limit=2&cursor=${p1.nextCursor}`, { token: a })).json;
    const p3 = (await call(env, 'GET', `/v1/jobs?limit=2&cursor=${p2.nextCursor}`, { token: a })).json;
    expect([...p1.jobs, ...p2.jobs, ...p3.jobs].map((j: { id: string }) => j.id)).toEqual([...ids].reverse());
    expect([p2.nextCursor === null, p3.nextCursor]).toEqual([false, null]);
  });

  it('another person\'s job id as a cursor yields an empty page (no probing), a malformed cursor or limit is 400', async () => {
    await mk(1, 'poem', 'done', { text: 'mine' });
    const other = await mk(2, 'poem', 'done', { text: 'x' });   // newer than mine: as a cursor it would put my job after it, if the cursor were trusted
    const r = await call(env, 'GET', `/v1/jobs?cursor=${other}`, { token: a });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ jobs: [], nextCursor: null });   // a cursor that is not mine matches no row of mine: nothing of theirs, and no hint that it exists
    for (const q of ['?cursor=nope', '?limit=0', '?limit=51', '?limit=abc']) expect((await call(env, 'GET', `/v1/jobs${q}`, { token: a })).json, q).toEqual({ error: 'INVALID_QUERY' });
    expect((await call(env, 'GET', '/v1/jobs')).status).toBe(401);
  });

  it('a job stopped because the person was erased is not shown as refunded', async () => {
    await mk(1, 'ai_image', 'failed', null, 'job:1:key-0002', 'erased');
    expect((await call(env, 'GET', '/v1/jobs', { token: a })).json.jobs[0].refunded).toBe(false);
  });
});

describe('GET /v1/jobs/:id/file', () => {
  it('streams the file of the caller\'s finished job with its type and a download name', async () => {
    const id = await mk(1, 'ai_image', 'done', { file: 'x' });
    await env.admin`update jobs.jobs set result = ${env.admin.json({ file: file(id) })} where id = ${id}`;
    const res = await env.app.request(`/v1/jobs/${id}/file`, { headers: { authorization: `Bearer ${a}` } });
    expect([res.status, await res.text()]).toEqual([200, 'FILEBYTES']);
    expect([res.headers.get('content-type'), res.headers.get('content-length'), res.headers.get('content-disposition'), res.headers.get('cache-control')])
      .toEqual(['image/png', '9', `attachment; filename="archajon-${id.slice(0, 8)}.png"`, 'no-store']);
    const v = await mk(1, 'greeting_video', 'done', { file: 'x' });
    await env.admin`update jobs.jobs set result = ${env.admin.json({ file: file(v, 'mp4') })} where id = ${v}`;
    expect((await env.app.request(`/v1/jobs/${v}/file`, { headers: { authorization: `Bearer ${a}` } })).headers.get('content-type')).toBe('video/mp4');
  });

  it('is 404 for someone else\'s job, a job that is not done, a poem (no file), an erased person\'s job and a swept file; 400 for a malformed id', async () => {
    const mine = await mk(1, 'ai_image', 'done', { file: 'x' });
    await env.admin`update jobs.jobs set result = ${env.admin.json({ file: file(mine) })} where id = ${mine}`;
    expect((await call(env, 'GET', `/v1/jobs/${mine}/file`, { token: b })).json).toEqual({ error: 'NOT_FOUND' });
    const running = await mk(1, 'ai_image', 'running');
    const poem = await mk(1, 'poem', 'done', { text: 'p' });
    const swept = await mk(1, 'ai_image', 'done', { file: 'x' });
    await env.admin`update jobs.jobs set result = ${env.admin.json({ file: `out/${swept}.png` })} where id = ${swept}`;
    for (const id of [running, poem, swept, '00000000-0000-4000-8000-000000000001']) expect((await call(env, 'GET', `/v1/jobs/${id}/file`, { token: a })).json, id).toEqual({ error: 'NOT_FOUND' });
    expect((await call(env, 'GET', '/v1/jobs/not-a-uuid/file', { token: a })).json).toEqual({ error: 'INVALID_ID' });
    await env.admin`insert into jobs.erased_users(user_id) values (1)`;
    expect((await call(env, 'GET', `/v1/jobs/${mine}/file`, { token: a })).json).toEqual({ error: 'NOT_FOUND' });
  });

  it('never serves a path the worker did not write for THIS job: another job\'s file, a traversal and a wrong extension are 404', async () => {
    const other = await mk(2, 'ai_image', 'done', { file: 'x' });
    const secretRel = file(other);
    for (const rel of [secretRel, '../secret.png', 'out/../../etc/passwd', 'exports/x.json', 'out/x.exe', '/etc/passwd']) {
      const id = await mk(1, 'ai_image', 'done', { file: rel });
      expect((await call(env, 'GET', `/v1/jobs/${id}/file`, { token: a })).json, rel).toEqual({ error: 'NOT_FOUND' });
    }
  });

  it('is 503 NOT_CONFIGURED when the API has no media directory', async () => {
    await mkUser(bare, 1, 'A');
    const t = await mkUser(bare, 1);
    const id = (await bare.admin<{ id: string }[]>`insert into jobs.jobs(user_id, kind, params, idempotency_key, state, result) values (1, 'ai_image', '{}', ${`k-${Math.random()}`}, 'done', ${bare.admin.json({ file: 'out/x.png' })}) returning id`)[0]!.id;
    expect((await call(bare, 'GET', `/v1/jobs/${id}/file`, { token: t })).json).toEqual({ error: 'NOT_CONFIGURED' });
  });
});
