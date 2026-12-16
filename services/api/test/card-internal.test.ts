// ARCHA.61: the bot's card routes: /internal/users/:id/card (state), /unlock (premium design invoice), /jobs (start, state, file).
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CARD_COSTLY_PER_HOUR, CARD_FONTS_PER_HOUR, CARD_IMAGES_PER_HOUR, SELFIES_PER_HOUR } from '../src/routes/card-internal.ts';
import { call, makeEnv, reset, type Env } from './helpers.ts';
import { internalCall } from './matrix.ts';

const media = mkdtempSync(join(tmpdir(), 'archajon-card-media-'));
mkdirSync(join(media, 'out'));
let env: Env;
beforeAll(async () => { env = await makeEnv({ MEDIA_DIR: media }); });
afterAll(async () => { await env.close(); });
beforeEach(async () => {
  await reset(env);
  await env.admin`truncate jobs.jobs, core.rate_limit_counters cascade`;
  await env.admin`delete from core.text_blocklist`;
  env.ledger.spends = []; env.ledger.refunds = []; env.ledger.invoices = []; env.ledger.entitlementsAnswer = null; env.ledger.spendError = null; env.ledger.invoiceError = null; env.ledger.fail = false;
});

const U = 4242;
const look = { name: 'Aziza', recipientKind: 'mother', language: 'uz', design: 'classic', style: 'script', wish: "Onajon, mehringiz mening eng katta boyligim.", mark: true };
const startJob = (body: unknown, id = U) => internalCall(env, 'POST', `/internal/users/${id}/card/jobs`, body);
const image = (over: Record<string, unknown> = {}, key = 'card-key-0001') => ({ kind: 'card_image', params: { ...look, ...over }, idempotencyKey: key });
const video = (over: Record<string, unknown> = {}, key = 'card-vid-0001') => ({ kind: 'card_video', params: { ...look, ...over }, idempotencyKey: key });
const wish = (free: boolean, key = 'card-wish-0001') => ({ kind: 'card_wish', params: { recipientKind: 'friend', language: 'ru' }, idempotencyKey: key, free });
const owns = (...ids: string[]) => { env.ledger.entitlementsAnswer = { userId: U, pro: { active: false }, items: ids.map((id) => ({ id, source: 'stars' as const })) }; };
const pro = () => { env.ledger.entitlementsAnswer = { userId: U, pro: { active: true, until: '2030-01-01T00:00:00.000Z' }, items: [] }; };
const jobs = () => env.admin`select user_id::int as u, kind, params, spend_key from jobs.jobs order by created_at`;
const mkJob = async (kind: string, state: string, result: unknown, key = 'k-' + Math.random()) => (await env.admin<{ id: string }[]>`insert into jobs.jobs(user_id, kind, params, idempotency_key, state, result, finished_at) values (${U}, ${kind}, '{}'::jsonb, ${key}, ${state}, ${result === null ? null : env.admin.json(result as never)}, now()) returning id`)[0]!.id;

describe('GET /internal/users/:id/card', () => {
  it('says who is Pro, which premium designs are owned and whether the first animation is still free', async () => {
    expect((await internalCall(env, 'GET', `/internal/users/${U}/card`)).json).toEqual({ pro: false, designs: [], videoFree: true });
    owns('card_design_gold', 'card_video_free_used', 'card_design_nope');   // gold was bought one by one before ARCHA.64
    expect((await internalCall(env, 'GET', `/internal/users/${U}/card`)).json).toEqual({ pro: false, designs: ['gold'], videoFree: false });
    for (const pack of ['all_card_designs', 'card_design_all']) {   // the pack (points or Stars) opens all six premium designs
      owns(pack);
      expect((await internalCall(env, 'GET', `/internal/users/${U}/card`)).json.designs, pack).toEqual(['gold', 'atlas', 'diamond', 'neon', 'aurora', 'suzani']);
    }
    pro();
    expect((await internalCall(env, 'GET', `/internal/users/${U}/card`)).json.pro).toBe(true);
  });
  it('a ledger that is down answers 502, a bad id 400, no signature 401', async () => {
    env.ledger.fail = true;
    expect((await internalCall(env, 'GET', `/internal/users/${U}/card`)).status).toBe(502);
    env.ledger.fail = false;
    expect((await internalCall(env, 'GET', '/internal/users/0/card')).status).toBe(400);
    expect((await call(env, 'GET', `/internal/users/${U}/card`)).status).toBe(401);
    expect((await internalCall(env, 'GET', `/internal/users/${U}/card`, undefined, { key: 'wrong-key-wrong-key' })).status).toBe(401);
  });
});

describe('POST /internal/users/:id/card/unlock', () => {
  it('opens a Stars invoice for a premium design in the buyer\'s language', async () => {
    const r = await internalCall(env, 'POST', `/internal/users/${U}/card/unlock`, { design: 'gold', lang: 'tr' });
    expect([r.status, r.json]).toEqual([200, { link: 'https://t.me/$fake-card_design_all', stars: 35 }]);
    expect(env.ledger.invoices).toEqual([{ userId: U, itemId: 'card_design_all', lang: 'tr' }]);   // ONE item opens every premium design, whichever one was pressed
  });
  it('refuses a free design (404), an owned one (409), an unknown one and extra fields (400); a down ledger is 502', async () => {
    expect((await internalCall(env, 'POST', `/internal/users/${U}/card/unlock`, { design: 'classic', lang: 'uz' })).status).toBe(404);
    owns('all_card_designs');
    expect((await internalCall(env, 'POST', `/internal/users/${U}/card/unlock`, { design: 'atlas', lang: 'uz' })).status).toBe(409);
    owns('card_design_atlas');   // a single old design does not stop the buyer from buying the pack
    expect((await internalCall(env, 'POST', `/internal/users/${U}/card/unlock`, { design: 'neon', lang: 'uz' })).status).toBe(200);
    for (const body of [{ design: 'nope', lang: 'uz' }, { design: 'gold', lang: 'xx' }, { design: 'gold', lang: 'uz', stars: 1 }, {}]) expect((await internalCall(env, 'POST', `/internal/users/${U}/card/unlock`, body)).status, JSON.stringify(body)).toBe(400);
    env.ledger.entitlementsAnswer = null;
    env.ledger.invoiceError = { status: 502, code: 'TELEGRAM_INVOICE_FAILED' };
    expect((await internalCall(env, 'POST', `/internal/users/${U}/card/unlock`, { design: 'gold', lang: 'uz' })).status).toBe(502);
    expect(env.ledger.invoices.every((i) => i.userId === U)).toBe(true);
  });
});

describe('ARCHA.64 K3: the sample and the small Stars pack', () => {
  const pack = (body: unknown = { pack: 'video', lang: 'ru' }) => internalCall(env, 'POST', `/internal/users/${U}/card/pack-invoice`, body);
  it('a card_preview job is free (no spend, even for a person with no points), 202, kept with the look; a locked design and a blocked word are refused like for a card', async () => {
    const r = await startJob({ kind: 'card_preview', params: { ...look, signature: 'Hurmat bilan, Ali' }, idempotencyKey: 'card-prv-0001' });
    expect([r.status, r.json.charged]).toEqual([202, 0]);
    expect(env.ledger.spends).toEqual([]);
    expect((await jobs()).map((j) => j.kind)).toEqual(['card_preview']);
    expect((await startJob({ kind: 'card_preview', params: { ...look, design: 'neon' }, idempotencyKey: 'card-prv-0002' })).json.error).toBe('DESIGN_LOCKED');
    await env.admin`insert into core.text_blocklist(pattern, kind) values ('badword', 'word')`;
    expect((await startJob({ kind: 'card_preview', params: { ...look, name: 'Badword' }, idempotencyKey: 'card-prv-0003' })).json.error).toBe('TEXT_BLOCKED');
    expect((await startJob({ kind: 'card_preview', params: { ...look, extra: 1 }, idempotencyKey: 'card-prv-0004' })).status).toBe(400);
  });
  it('samples share the small hourly budget of animations (a sample costs real render time)', async () => {
    await env.admin`select core.hit_rate_limit(${`cx:${U}`}, 3600, 1000000) from generate_series(1, ${CARD_COSTLY_PER_HOUR})`;
    expect((await startJob({ kind: 'card_preview', params: look, idempotencyKey: 'card-prv-0005' })).status).toBe(429);
  });
  it('pack-invoice asks the ledger for the card_video_pack invoice in the language of the buyer and returns link and Stars', async () => {
    const r = await pack();
    expect([r.status, r.json.link]).toEqual([200, 'https://t.me/$fake-card_video_pack']);
    expect(env.ledger.invoices).toEqual([{ userId: U, itemId: 'card_video_pack', lang: 'ru' }]);
  });
  it('an unknown pack or extra field is 400, an unknown catalogue item 404, too many open invoices 429, a down ledger 502, no signature 401', async () => {
    for (const b of [{ pack: 'x', lang: 'ru' }, { pack: 'video' }, { pack: 'video', lang: 'ru', itemId: 'pack_100' }, {}]) expect((await pack(b)).status, JSON.stringify(b)).toBe(400);
    env.ledger.invoiceError = { status: 404, code: 'UNKNOWN_ITEM' }; expect((await pack()).status).toBe(404);
    env.ledger.invoiceError = { status: 429, code: 'TOO_MANY_OPEN_INVOICES' }; expect((await pack()).status).toBe(429);
    env.ledger.invoiceError = { status: 502, code: 'TELEGRAM_INVOICE_FAILED' }; expect((await pack()).status).toBe(502);
    expect((await call(env, 'POST', `/internal/users/${U}/card/pack-invoice`, { body: { pack: 'video', lang: 'ru' } })).status).toBe(401);
  });
});

describe('POST /internal/users/:id/card/unlock-points', () => {
  const pts = (body: unknown = { key: 'card-pts-0001' }) => internalCall(env, 'POST', `/internal/users/${U}/card/unlock-points`, body);
  it('spends the ledger item all_card_designs once under a key of the person and the press', async () => {
    const r = await pts();
    expect(r.status).toBe(200);
    expect(env.ledger.spends).toEqual([{ userId: U, itemId: 'all_card_designs', idempotencyKey: `card:${U}:all:card-pts-0001` }]);
  });
  it('too few points 409 INSUFFICIENT_POINTS, already owned 409 ALREADY_OWNED, a down ledger 502, a bad key or extra field 400, no signature 401', async () => {
    env.ledger.spendError = { status: 409, code: 'INSUFFICIENT_POINTS' };
    expect([(await pts()).status, (await pts()).json.error]).toEqual([409, 'INSUFFICIENT_POINTS']);
    env.ledger.spendError = { status: 409, code: 'ALREADY_OWNED' };
    expect((await pts()).json.error).toBe('ALREADY_OWNED');
    env.ledger.spendError = { status: 502, code: 'DOWN' };
    expect((await pts()).status).toBe(502);
    env.ledger.spendError = null;
    for (const b of [{ key: 'short' }, { key: 'x'.repeat(33) }, { key: 'card-pts-0001', itemId: 'all_tree_designs' }, {}]) expect((await pts(b)).status, JSON.stringify(b)).toBe(400);
    expect((await call(env, 'POST', `/internal/users/${U}/card/unlock-points`, { body: { key: 'card-pts-0001' } })).status).toBe(401);
  });
});

describe('POST /internal/users/:id/card/jobs', () => {
  it('the sign-off is accepted (also null) and kept in the job; it goes through the blocklist like the name', async () => {
    await env.admin`insert into core.text_blocklist(pattern, kind) values ('badword', 'word')`;
    expect((await startJob(image({ signature: 'Hurmat bilan, Ali' }, 'card-sig-0001'))).status).toBe(202);
    expect((await startJob(image({ signature: null }, 'card-sig-0002'))).status).toBe(202);
    const r = await startJob(image({ signature: 'Hurmat bilan, Badword' }, 'card-sig-0003'));
    expect([r.status, r.json.error]).toEqual([422, 'TEXT_BLOCKED']);
    expect((await jobs()).map((j) => (j.params as { signature?: string | null }).signature)).toEqual(['Hurmat bilan, Ali', null]);
  });
  it('the lettering collage is free (no spend), refused for a locked design like the card itself, checks the name, and has its own hourly budget', async () => {
    const fonts = (over: Record<string, unknown> = {}, key = 'card-fnt-0001') => ({ kind: 'card_fonts', params: { name: 'Aziza', design: 'night', language: 'uz', ...over }, idempotencyKey: key });
    const ok = await startJob(fonts());
    expect(ok.status).toBe(202);
    expect(ok.json.charged).toBe(0);
    expect(env.ledger.spends).toEqual([]);
    expect((await startJob(fonts({ design: 'neon' }, 'card-fnt-0002'))).status).toBe(403);   // a locked design is not shown for free either
    await env.admin`insert into core.text_blocklist(pattern, kind) values ('badword', 'word')`;
    expect((await startJob(fonts({ name: 'Badword' }, 'card-fnt-0003'))).json.error).toBe('TEXT_BLOCKED');
    for (const bad of [{ wish: 'x' }, { style: 'bold' }, { name: 't.me/x' }, { design: 'comic' }]) expect((await startJob(fonts(bad, 'card-fnt-0004'))).status, JSON.stringify(bad)).toBe(400);
    await env.admin`select core.hit_rate_limit(${`cf:${U}`}, 3600, 1000000) from generate_series(1, ${CARD_FONTS_PER_HOUR})`;
    expect((await startJob(fonts({}, 'card-fnt-0005'))).status).toBe(429);
    expect((await startJob(image({}, 'card-img-0001'))).status).toBe(202);   // the card budget is untouched by looking at the styles
  });
  it('a card picture is free: no ledger call, the job is queued with the validated params', async () => {
    const r = await startJob(image());
    expect([r.status, r.json]).toEqual([202, { jobId: expect.stringMatching(/^[0-9a-f-]{36}$/), created: true, charged: 0 }]);
    expect(env.ledger.spends).toEqual([]);
    expect(await jobs()).toEqual([{ u: U, kind: 'card_image', params: look, spend_key: null }]);
  });
  it('a retry with the same key is the same job', async () => {
    const a = await startJob(image()); const b = await startJob(image());
    expect([b.json.jobId, b.json.created]).toEqual([a.json.jobId, false]);
    expect(await jobs()).toHaveLength(1);
  });
  it('an animation: the ledger charges card_video (the first one is free there); Pro is never charged', async () => {
    expect((await startJob(video())).status).toBe(202);
    expect(env.ledger.spends).toEqual([{ userId: U, itemId: 'card_video', idempotencyKey: `job:${U}:card-vid-0001` }]);
    expect((await jobs())[0]!.spend_key).toBe(`job:${U}:card-vid-0001`);
    pro();
    expect((await startJob(video({}, 'card-vid-0002'))).json.charged).toBe(0);
    expect(env.ledger.spends).toHaveLength(1);
  });
  it('an AI wish: free ones are never charged, the others cost card_ai_wish; no points is 409', async () => {
    expect((await startJob(wish(true))).status).toBe(202);
    expect(env.ledger.spends).toEqual([]);
    expect((await startJob(wish(false, 'card-wish-0002'))).status).toBe(202);
    expect(env.ledger.spends).toEqual([{ userId: U, itemId: 'card_ai_wish', idempotencyKey: `job:${U}:card-wish-0002` }]);
    env.ledger.spendError = { status: 409, code: 'INSUFFICIENT_POINTS' };
    const r = await startJob(wish(false, 'card-wish-0003'));
    expect([r.status, r.json.error]).toEqual([409, 'INSUFFICIENT_POINTS']);
    expect(await jobs()).toHaveLength(2);
  });
  it('a premium design needs the entitlement (403 DESIGN_LOCKED), owning it opens it', async () => {
    const locked = await startJob(image({ design: 'gold' }));
    expect([locked.status, locked.json.error]).toEqual([403, 'DESIGN_LOCKED']);
    expect((await startJob(video({ design: 'atlas' }))).status).toBe(403);
    expect(env.ledger.spends).toEqual([]);   // refused before any charge
    owns('card_design_gold');
    expect((await startJob(image({ design: 'gold' }, 'card-key-0002'))).status).toBe(202);
    expect((await startJob(image({ design: 'atlas' }, 'card-key-0003'))).status).toBe(403);   // owning gold does not open atlas
    expect((await startJob(image({ design: 'neon' }, 'card-key-0004'))).status).toBe(403);
    owns('all_card_designs');   // the pack opens all six
    for (const [i, d] of ['atlas', 'diamond', 'neon', 'aurora', 'suzani'].entries()) expect((await startJob(image({ design: d }, `card-pack-000${i}`))).status, d).toBe(202);
    pro();   // Pro includes the pack in the ledger (all_card_designs): that is what the ledger reports
    env.ledger.entitlementsAnswer = { userId: U, pro: { active: true, until: '2030-01-01T00:00:00.000Z' }, items: [{ id: 'all_card_designs', source: 'subscription' as const }] };
    expect((await startJob(image({ design: 'suzani' }, 'card-pro-0001'))).status).toBe(202);
  });
  it('the name and the wish go through the text blocklist; nothing is charged or queued', async () => {
    await env.admin`insert into core.text_blocklist(pattern, kind) values ('badword', 'word'), ('evil', 'word')`;
    const r1 = await startJob(video({ name: 'Badword' })); const r2 = await startJob(image({ wish: 'you are evil' }, 'card-key-0009'));
    expect([r1.status, r1.json.error, r2.status, r2.json.error]).toEqual([422, 'TEXT_BLOCKED', 422, 'TEXT_BLOCKED']);
    expect(env.ledger.spends).toEqual([]);
    expect(await jobs()).toHaveLength(0);
  });
  it.each([
    ['link in the name', image({ name: 't.me/x' })], ['digits first', image({ name: '1Ali' })], ['name too long', image({ name: 'a'.repeat(25) })], ['unknown design', image({ design: 'comic' })], ['link in the wish', image({ wish: 'see t.me/x' })], ['@username in the wish', image({ wish: 'write @ali' })], ['sign-off with a link', image({ signature: 'a.com/x' })], ['empty sign-off', image({ signature: '' })], ['sign-off too long', image({ signature: 'a'.repeat(64) })],
    ['unknown style', image({ style: 'comic' })], ['unknown kind', image({ recipientKind: 'boss' })], ['unknown language', image({ language: 'fr' })], ['empty wish', image({ wish: '  ' })],
    ['long wish', image({ wish: 'w'.repeat(301) })], ['control char in the wish', image({ wish: 'a\u0007b' })], ['mark not boolean', image({ mark: 'yes' })], ['short key', image({}, 'short')],
    ['extra param', image({ inputPath: '/etc/passwd' })], ['unknown job kind', { kind: 'ai_image', params: { prompt: 'x' }, idempotencyKey: 'card-key-0001' }], ['wish with a name', { kind: 'card_wish', params: { recipientKind: 'friend', language: 'ru', name: 'Ali' }, idempotencyKey: 'card-wish-0009', free: true }],
    ['wish without free', { kind: 'card_wish', params: { recipientKind: 'friend', language: 'ru' }, idempotencyKey: 'card-wish-0009' }],
  ])('refuses %s (400) and does nothing', async (_n, body) => {
    expect((await startJob(body)).status).toBe(400);
    expect(env.ledger.spends).toEqual([]);
    expect(await jobs()).toHaveLength(0);
  });
  it('pictures are limited per hour (own budget), animations and wishes have a smaller one', async () => {
    await env.admin`select core.hit_rate_limit(${`cj:${U}`}, 3600, 1000000) from generate_series(1, ${CARD_IMAGES_PER_HOUR})`;
    const r = await startJob(image());
    expect([r.status, r.json.error]).toEqual([429, 'RATE_LIMITED']);
    await env.admin`select core.hit_rate_limit(${`cx:${U}`}, 3600, 1000000) from generate_series(1, ${CARD_COSTLY_PER_HOUR})`;
    expect((await startJob(video())).status).toBe(429);
    expect((await startJob(wish(true))).status).toBe(429);
    expect(env.ledger.spends).toEqual([]);   // the limit is checked before the charge
  });
  it('a ledger that is down for the entitlement check is 502 and nothing is queued; no signature is 401', async () => {
    env.ledger.fail = true;
    expect((await startJob(image())).status).toBe(502);
    env.ledger.fail = false;
    expect((await call(env, 'POST', `/internal/users/${U}/card/jobs`, { body: image() })).status).toBe(401);
    expect(await jobs()).toHaveLength(0);
  });
});

describe('GET /internal/users/:id/card/jobs/:jobId', () => {
  const state = (id: string, q = '') => internalCall(env, 'GET', `/internal/users/${U}/card/jobs/${id}${q}`);
  it('shows the state of an own card job and the text of a finished AI wish', async () => {
    const w = await mkJob('card_wish', 'done', { text: 'Yangi yil muborak!' });
    expect((await state(w)).json).toEqual({ state: 'done', text: 'Yangi yil muborak!', hasFile: false, refunded: false });
    const i = await mkJob('card_image', 'done', { file: `out/x.png` });
    expect((await state(i)).json).toEqual({ state: 'done', text: null, hasFile: true, refunded: false });
    expect((await state(await mkJob('card_image', 'queued', null))).json.state).toBe('queued');
  });
  it('is 404 for another kind of job, someone else\'s job and an unknown id; 400 for a malformed id or query', async () => {
    expect((await state(await mkJob('poem', 'done', { text: 'p' }))).status).toBe(404);
    const other = (await env.admin<{ id: string }[]>`insert into jobs.jobs(user_id, kind, params, idempotency_key, state) values (99, 'card_image', '{}'::jsonb, 'other-key-1', 'queued') returning id`)[0]!.id;
    expect((await state(other)).status).toBe(404);
    expect((await state('00000000-0000-4000-8000-000000000000')).status).toBe(404);
    expect((await state('not-a-uuid')).status).toBe(400);
    expect((await state(await mkJob('card_wish', 'queued', null), '?key=short')).status).toBe(400);
  });
  it('a blocked AI wish is never shown: state rejected, and the point is refunded under the job key', async () => {
    await env.admin`insert into core.text_blocklist(pattern, kind) values ('evil', 'word')`;
    const w = await mkJob('card_wish', 'done', { text: 'An evil wish' });
    expect((await state(w, '?key=card-wish-0002&lang=en')).json).toEqual({ state: 'rejected', text: null, hasFile: false, refunded: true });
    expect(env.ledger.refunds).toEqual([{ userId: U, idempotencyKey: `job:${U}:card-wish-0002` }]);
    expect((await state(w, '?lang=en')).json.state).toBe('rejected');   // without a key nothing is refunded (a free wish)
    expect(env.ledger.refunds).toHaveLength(1);
  });
  it('an empty AI wish is rejected too', async () => {
    expect((await state(await mkJob('card_wish', 'done', { text: '   ' }))).json.state).toBe('rejected');
  });
});

describe('GET /internal/users/:id/card/jobs/:jobId/file', () => {
  it('streams the finished picture or video of the person\'s own job, nothing else', async () => {
    const id = await mkJob('card_image', 'done', null);
    writeFileSync(join(media, 'out', `${id}.png`), 'PNGBYTES');
    await env.admin`update jobs.jobs set result = ${env.admin.json({ file: `out/${id}.png` })} where id = ${id}`;
    const ok = await internalCall(env, 'GET', `/internal/users/${U}/card/jobs/${id}/file`);
    expect(ok.status).toBe(200);
    expect((await internalCall(env, 'GET', `/internal/users/77/card/jobs/${id}/file`)).status).toBe(404);   // another person
    expect((await internalCall(env, 'GET', `/internal/users/${U}/card/jobs/bad/file`)).status).toBe(400);
    expect((await call(env, 'GET', `/internal/users/${U}/card/jobs/${id}/file`)).status).toBe(401);
  });
});

describe('ARCHA.64 K7: the AI portrait (selfie upload and the job)', () => {
  const jpeg = (n = 5000, tail = 7) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(n, tail)]);
  const png = () => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(3000, 1)]);
  const upload = (bytes: Buffer | string, id = U) => internalCall(env, 'POST', `/internal/users/${id}/card/selfie`, { image: typeof bytes === 'string' ? bytes : bytes.toString('base64') });
  const portrait = (over: Record<string, unknown> = {}, id = U) => internalCall(env, 'POST', `/internal/users/${id}/card/portrait`, { style: 'anime', ref: 'sf-4242-00000000-0000-4000-8000-000000000000.jpg', language: 'en', idempotencyKey: 'prt-key-0001', ...over });
  const stored = async (bytes: Buffer = jpeg()) => (await upload(bytes)).json.ref as string;
  beforeEach(() => { for (const f of existsSync(join(media, 'inputs')) ? readdirSync(join(media, 'inputs')) : []) writeFileSync(join(media, 'inputs', f), ''); });

  it('stores a JPEG or a PNG under a name the API makes (sf-<user>-<uuid>), byte for byte, and answers 201 with that name only', async () => {
    const b = jpeg();
    const r = await upload(b);
    expect(r.status).toBe(201);
    expect(r.json.ref).toMatch(new RegExp(`^sf-${U}-[0-9a-f-]{36}\\.jpg$`));
    expect(Object.keys(r.json)).toEqual(['ref']);
    expect(readFileSync(join(media, 'inputs', r.json.ref)).equals(b)).toBe(true);
    expect((await upload(png())).json.ref).toMatch(/\.png$/);
    expect((await upload(b)).json.ref).not.toBe(r.json.ref);   // every upload is a file of its own
  });
  it('a body of 100 KB is fine here (the small cap of the other routes does not apply) but a text, a tiny file, an HTML file named like a picture are refused 422 and nothing is stored', async () => {
    const before = readdirSync(join(media, 'inputs')).length;
    expect((await upload(jpeg(100_000))).status).toBe(201);
    for (const bad of [Buffer.from('<html>' + 'x'.repeat(5000)), Buffer.from([0xff, 0xd8, 0xff, 1]), Buffer.alloc(5000, 0), Buffer.from('GIF89a' + 'x'.repeat(5000))]) expect((await upload(bad)).status).toBe(422);
    expect(readdirSync(join(media, 'inputs')).length).toBe(before + 1);
  });
  it('over 3 MB is 422 FILE_TOO_LARGE, bad base64 or an extra field is 400, no signature 401, the other routes keep the small body cap', async () => {
    expect((await upload(jpeg(3_000_001))).json.error).toBe('FILE_TOO_LARGE');
    expect((await upload('not base64 !!')).status).toBe(400);
    expect((await internalCall(env, 'POST', `/internal/users/${U}/card/selfie`, { image: jpeg().toString('base64'), name: 'x' })).status).toBe(400);
    expect((await call(env, 'POST', `/internal/users/${U}/card/selfie`, { body: { image: jpeg().toString('base64') } })).status).toBe(401);
    expect((await internalCall(env, 'POST', `/internal/users/${U}/card/jobs`, { kind: 'card_image', params: { ...look, wish: 'x'.repeat(70_000) }, idempotencyKey: 'card-key-big1' })).status).toBe(413);
  });
  it('a person may upload only a few selfies an hour (each is a file on the disk)', async () => {
    await env.admin`select core.hit_rate_limit(${`sf:${U}`}, 3600, 1000000) from generate_series(1, ${SELFIES_PER_HOUR})`;
    const r = await upload(jpeg());
    expect([r.status, r.json.error]).toEqual([429, 'RATE_LIMITED']);
  });
  it('the portrait job: ai_image is charged 6 points through the ledger under the job key; the prompt is built from the style; the selfie is the job input; kind card_portrait', async () => {
    const ref = await stored();
    const r = await portrait({ ref });
    expect(r.status).toBe(202);
    expect(env.ledger.spends).toEqual([{ userId: U, itemId: 'ai_image', idempotencyKey: `job:${U}:prt-key-0001` }]);
    const [j] = await jobs();
    expect(j).toMatchObject({ kind: 'card_portrait' });
    expect(j!.params).toEqual({ prompt: expect.stringContaining('anime illustration'), inputPath: ref });
    expect((j!.params as { prompt: string }).prompt.length).toBeLessThanOrEqual(500);
    const again = await portrait({ ref });   // the same key: the same job, one charge
    expect(again.json.jobId).toBe(r.json.jobId);
    expect(await jobs()).toHaveLength(1);
  });
  it('a custom style carries the words after the fixed frame; the words need no link, 1..200 characters, and a sample style takes none', async () => {
    const ref = await stored();
    expect((await portrait({ ref, style: 'custom', prompt: 'as a knight' })).status).toBe(202);
    expect(((await jobs())[0]!.params as { prompt: string }).prompt).toMatch(/Keep the face clearly recognisable.*Style: as a knight$/);
    for (const [i, bad] of [{ style: 'custom' }, { style: 'custom', prompt: 't.me/x' }, { style: 'custom', prompt: '@ali' }, { style: 'custom', prompt: 'a'.repeat(201) }, { style: 'anime', prompt: 'extra words' }, { style: 'comic' }, { ref: 'sf-4242-x.jpg' }, { ref: '../../etc/passwd' }, { extra: 1 }].entries())
      expect((await portrait({ ref, idempotencyKey: `prt-bad-000${i}`, ...bad })).status, JSON.stringify(bad)).toBe(400);
    expect(await jobs()).toHaveLength(1);
  });
  it('a blocked word in the words is 422 before anything is charged; somebody else\'s selfie and a missing file answer like nothing (404); too few points 409 and no job', async () => {
    const ref = await stored();
    await env.admin`insert into core.text_blocklist(pattern, kind) values ('badword', 'word')`;
    const r = await portrait({ ref, style: 'custom', prompt: 'a badword here' });
    expect([r.status, r.json.error]).toEqual([422, 'TEXT_BLOCKED']);
    const theirs = (await upload(jpeg(), 999)).json.ref as string;   // a real file, but another person's
    expect((await portrait({ ref: theirs })).status).toBe(404);
    expect((await portrait({ ref: `sf-${U}-11111111-2222-4333-8444-555555555555.jpg` })).status).toBe(404);   // not stored
    expect(env.ledger.spends).toEqual([]);
    env.ledger.spendError = { status: 409, code: 'INSUFFICIENT_POINTS' };
    const poor = await portrait({ ref });
    expect([poor.status, poor.json.error]).toEqual([409, 'INSUFFICIENT_POINTS']);
    expect(await jobs()).toHaveLength(0);
  });
  it('portraits share the small hourly budget of the costly card jobs; the card status route shows the job and its file like any card job', async () => {
    const ref = await stored();
    await env.admin`select core.hit_rate_limit(${`cx:${U}`}, 3600, 1000000) from generate_series(1, ${CARD_COSTLY_PER_HOUR})`;
    expect((await portrait({ ref })).status).toBe(429);
    await env.admin`truncate core.rate_limit_counters`;
    const r = await portrait({ ref });
    expect((await internalCall(env, 'GET', `/internal/users/${U}/card/jobs/${r.json.jobId}`)).json).toMatchObject({ state: 'queued' });
  });
  it('pack-invoice for the portrait asks the ledger for ai_portrait_pack', async () => {
    const r = await internalCall(env, 'POST', `/internal/users/${U}/card/pack-invoice`, { pack: 'portrait', lang: 'tr' });
    expect([r.status, r.json.link]).toEqual([200, 'https://t.me/$fake-ai_portrait_pack']);
    expect(env.ledger.invoices).toEqual([{ userId: U, itemId: 'ai_portrait_pack', lang: 'tr' }]);
  });
});
