// Flow 8 (ARCHA.61): the chat card end to end through the real API (internal card routes), ledger and worker runner:
// a free picture, a premium design bought with Stars, the first free animation then 2 points, AI wishes (free and paid, moderation, refund), Pro.
import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HMAC_KEY, balanceOf, boot, buyPack, expectLedgerInvariants, internalLedger, signup, uid, type Flows } from './harness.ts';

let f: Flows;
beforeAll(async () => { f = await boot(); });
afterAll(async () => { await f.close(); });

const KEY = HMAC_KEY;
/** what the bot sends to the API: an HMAC-signed internal call */
async function internal(method: 'GET' | 'POST', path: string, payload?: unknown) {
  const raw = payload === undefined ? '' : JSON.stringify(payload);
  const ts = String(Math.floor(Date.now() / 1000));
  const res = await f.api.request(path, { method, headers: { 'x-internal-timestamp': ts, 'x-internal-signature': createHmac('sha256', KEY).update(`${ts}.${raw}`).digest('hex'), 'content-type': 'application/json' }, ...(method === 'POST' ? { body: raw } : {}) });
  const buf = Buffer.from(await res.arrayBuffer());
  let json: any = null; try { json = JSON.parse(buf.toString('utf8')); } catch { /* a file */ }
  return { status: res.status, json, bytes: buf };
}
const look = { name: 'Aziza', recipientKind: 'mother', language: 'uz', design: 'classic', style: 'script', wish: 'Onajon, yangi yil muborak!', mark: true };
const start = (u: number, kind: string, params: unknown, key: string, extra: Record<string, unknown> = {}) => internal('POST', `/internal/users/${u}/card/jobs`, { kind, params, idempotencyKey: key, ...extra });
async function finish(jobId: string) {
  for (let i = 0; i < 6; i++) {
    await f.admin`update jobs.jobs set run_after = now() where id = ${jobId} and state = 'queued'`;
    await f.worker.runJobs();
    const s = (await f.admin`select state from jobs.jobs where id = ${jobId}`)[0]!['state'];
    if (s === 'done' || s === 'failed') return s as string;
  }
  throw new Error('job never finished');
}
const state = (u: number, jobId: string, q = '') => internal('GET', `/internal/users/${u}/card/jobs/${jobId}${q}`);

describe('card picture (free)', () => {
  it('start -> worker draws it -> the person fetches the file; nothing is charged and nobody else can read it', async () => {
    const u = await signup(f, uid());
    const a = await start(u.id, 'card_image', look, `img-${u.id}-0001`);
    expect(a.status).toBe(202);
    expect(a.json).toMatchObject({ created: true, charged: 0 });
    expect(await finish(a.json.jobId)).toBe('done');
    expect((await state(u.id, a.json.jobId)).json).toEqual({ state: 'done', text: null, hasFile: true, refunded: false });
    const file = await internal('GET', `/internal/users/${u.id}/card/jobs/${a.json.jobId}/file`);
    expect([file.status, file.bytes.toString()]).toEqual([200, 'CARDPNG']);
    expect((await internal('GET', `/internal/users/${uid()}/card/jobs/${a.json.jobId}/file`)).status).toBe(404);
    expect(await f.admin`select 1 from ledger.spend_log where user_id = ${u.id}`).toHaveLength(0);
    expect(await balanceOf(f, u.id)).toBe(0);
  });
  it('the renderer dying fails the job after its retries; no points were involved', async () => {
    const u = await signup(f, uid());
    const a = await start(u.id, 'card_image', look, `img-${u.id}-0002`);
    f.providers.fail = 'chrome crashed';
    try { expect(await finish(a.json.jobId)).toBe('failed'); } finally { f.providers.fail = null; }
    expect((await state(u.id, a.json.jobId)).json).toMatchObject({ state: 'failed', hasFile: false });
  });
});

describe('premium designs: one purchase opens all six (Stars or points)', () => {
  it('locked until paid: the job is refused, the invoice costs 12 Stars, paying opens every premium design for good', async () => {
    const u = await signup(f, uid());
    expect((await internal('GET', `/internal/users/${u.id}/card`)).json).toEqual({ pro: false, designs: [], videoFree: true });
    const locked = await start(u.id, 'card_image', { ...look, design: 'gold' }, `img-${u.id}-0003`);
    expect([locked.status, locked.json.error]).toEqual([403, 'DESIGN_LOCKED']);

    const inv = await internal('POST', `/internal/users/${u.id}/card/unlock`, { design: 'gold', lang: 'uz' });
    expect(inv.status).toBe(200);
    expect(inv.json.stars).toBe(12);
    const [row] = await f.admin<{ payload: string; id: string }[]>`select payload, id from ledger.invoices where user_id = ${u.id} and item_id = 'card_design_all'`;
    expect((await internalLedger(f, 'POST', '/v1/stars/pre-checkout', { userId: u.id, invoicePayload: row!.payload, totalAmount: 12, currency: 'XTR' })).json).toEqual({ ok: true });
    const paid = await internalLedger(f, 'POST', '/v1/stars/paid', { userId: u.id, telegramChargeId: `chg-${u.id}-all`, invoicePayload: row!.payload, totalAmount: 12 });
    expect(paid.json).toMatchObject({ duplicate: false, kind: 'item', design: 'all' });

    expect((await internal('GET', `/internal/users/${u.id}/card`)).json.designs).toEqual(['gold', 'atlas', 'diamond', 'neon', 'aurora', 'suzani']);
    expect((await internal('POST', `/internal/users/${u.id}/card/unlock`, { design: 'gold', lang: 'uz' })).status).toBe(409);   // already owned
    for (const [i, d] of ['gold', 'atlas', 'neon'].entries()) {
      const open = await start(u.id, 'card_image', { ...look, design: d, signature: 'Hurmat bilan, Ali' }, `img-${u.id}-010${i}`);
      expect(open.status, d).toBe(202);
      expect(await finish(open.json.jobId)).toBe('done');
    }
    expect(await balanceOf(f, u.id)).toBe(0);   // no points were involved
    await expectLedgerInvariants(f, [u.id]);
  });
  it('with points: 3 points open the same six designs; too few points opens nothing; a second try is "already owned"', async () => {
    const u = await signup(f, uid());
    const poor = await internal('POST', `/internal/users/${u.id}/card/unlock-points`, { key: `pts-${u.id}-0001` });
    expect([poor.status, poor.json.error]).toEqual([409, 'INSUFFICIENT_POINTS']);
    expect((await internal('GET', `/internal/users/${u.id}/card`)).json.designs).toEqual([]);
    await buyPack(f, u.id, 'pack_5');
    expect((await internal('POST', `/internal/users/${u.id}/card/unlock-points`, { key: `pts-${u.id}-0002` })).json).toMatchObject({ charged: 3, balance: 2 });
    expect((await internal('GET', `/internal/users/${u.id}/card`)).json.designs).toHaveLength(6);
    expect((await internal('POST', `/internal/users/${u.id}/card/unlock-points`, { key: `pts-${u.id}-0003` })).json.error).toBe('ALREADY_OWNED');
    expect((await start(u.id, 'card_image', { ...look, design: 'suzani' }, `img-${u.id}-0201`)).status).toBe(202);
    expect(await balanceOf(f, u.id)).toBe(2);
    await expectLedgerInvariants(f, [u.id]);
  });
  it('the lettering collage is a free job of its own: drawn by the worker, readable as a file, no points', async () => {
    const u = await signup(f, uid());
    const r = await start(u.id, 'card_fonts', { name: 'Aziza', design: 'night', language: 'uz' }, `fnt-${u.id}-0001`);
    expect(r.json).toMatchObject({ created: true, charged: 0 });
    expect(await finish(r.json.jobId)).toBe('done');
    expect((await internal('GET', `/internal/users/${u.id}/card/jobs/${r.json.jobId}/file`)).bytes.toString()).toBe('CARDFONTS');
    expect(await balanceOf(f, u.id)).toBe(0);
  });
});

describe('animation: first free, then 2 points', () => {
  it('the first is free, the second costs 2 and needs the points, a failed one gives them back', async () => {
    const u = await signup(f, uid());
    const first = await start(u.id, 'card_video', look, `vid-${u.id}-0001`);
    expect(first.json).toMatchObject({ created: true, charged: 0 });
    expect(await finish(first.json.jobId)).toBe('done');
    expect((await internal('GET', `/internal/users/${u.id}/card/jobs/${first.json.jobId}/file`)).bytes.toString()).toBe('CARDMP4');
    expect((await internal('GET', `/internal/users/${u.id}/card`)).json.videoFree).toBe(false);

    const poor = await start(u.id, 'card_video', look, `vid-${u.id}-0002`);
    expect([poor.status, poor.json.error]).toEqual([409, 'INSUFFICIENT_POINTS']);
    expect(await f.admin`select 1 from jobs.jobs where user_id = ${u.id}`).toHaveLength(1);

    await buyPack(f, u.id, 'pack_5');
    expect(await balanceOf(f, u.id)).toBe(5);
    const second = await start(u.id, 'card_video', look, `vid-${u.id}-0003`);
    expect(second.json).toMatchObject({ created: true, charged: 2 });
    expect(await balanceOf(f, u.id)).toBe(3);
    expect((await start(u.id, 'card_video', look, `vid-${u.id}-0003`)).json).toMatchObject({ jobId: second.json.jobId, created: false, charged: 0 });   // a retry is free
    expect(await balanceOf(f, u.id)).toBe(3);

    f.providers.fail = 'encoder crashed';
    try { expect(await finish(second.json.jobId)).toBe('failed'); } finally { f.providers.fail = null; }
    await f.worker.pump(); await f.worker.pump();
    expect(await balanceOf(f, u.id)).toBe(5);   // the 2 points are back
    expect((await state(u.id, second.json.jobId)).json).toMatchObject({ state: 'failed', refunded: true });
    await expectLedgerInvariants(f, [u.id]);
  });
});

describe('AI wish', () => {
  const wish = (u: number, key: string, free: boolean) => start(u, 'card_wish', { recipientKind: 'friend', language: 'ru' }, key, { free });
  it('a free wish costs nothing; the text comes back from the language model for the kind and language', async () => {
    const u = await signup(f, uid());
    const a = await wish(u.id, `wish-${u.id}-0001`, true);
    expect(a.json).toMatchObject({ created: true, charged: 0 });
    expect(await finish(a.json.jobId)).toBe('done');
    expect(f.providers.llm.at(-1)).toMatchObject({ prompt: 'friend', language: 'ru', task: 'wish' });
    expect((await state(u.id, a.json.jobId, '?lang=ru')).json).toMatchObject({ state: 'done', text: 'poem about friend' });
  });
  it('a paid wish costs 1 point; with no points it is refused', async () => {
    const u = await signup(f, uid());
    expect((await wish(u.id, `wish-${u.id}-0002`, false)).json.error).toBe('INSUFFICIENT_POINTS');
    await buyPack(f, u.id, 'pack_5');
    const a = await wish(u.id, `wish-${u.id}-0003`, false);
    expect(a.json.charged).toBe(1);
    expect(await balanceOf(f, u.id)).toBe(4);
    expect(await finish(a.json.jobId)).toBe('done');
    expect(await balanceOf(f, u.id)).toBe(4);
  });
  it('a wish that the text blocklist catches is never shown and its point is given back', async () => {
    const u = await signup(f, uid());
    await buyPack(f, u.id, 'pack_5');
    await f.admin`insert into core.text_blocklist(pattern, kind) values ('friend', 'word') on conflict do nothing`;
    try {
      const key = `wish-${u.id}-0004`;
      const a = await wish(u.id, key, false);
      expect(await balanceOf(f, u.id)).toBe(4);
      expect(await finish(a.json.jobId)).toBe('done');   // the fake model says "poem about friend"
      const s = await state(u.id, a.json.jobId, `?key=${key}&lang=ru`);
      expect(s.json).toEqual({ state: 'rejected', text: null, hasFile: false, refunded: true });
      expect(await balanceOf(f, u.id)).toBe(5);
      expect((await state(u.id, a.json.jobId, `?key=${key}&lang=ru`)).json.state).toBe('rejected');
      expect(await balanceOf(f, u.id)).toBe(5);   // asked again: refunded once
    } finally {
      await f.admin`delete from core.text_blocklist where pattern = 'friend'`;
    }
    await expectLedgerInvariants(f, [u.id]);
  });
  it('a failing model fails the job and returns the point', async () => {
    const u = await signup(f, uid());
    await buyPack(f, u.id, 'pack_5');
    const a = await wish(u.id, `wish-${u.id}-0005`, false);
    f.providers.fail = 'model down';
    try { expect(await finish(a.json.jobId)).toBe('failed'); } finally { f.providers.fail = null; }
    await f.worker.pump(); await f.worker.pump();
    expect(await balanceOf(f, u.id)).toBe(5);
  });
});

describe('Pro', () => {
  it('Pro animations are never charged', async () => {
    const u = await signup(f, uid());
    const inv = await internalLedger(f, 'POST', '/v1/invoices', { userId: u.id, itemId: 'pro' });
    const payload = (await f.admin<{ payload: string }[]>`select payload from ledger.invoices where id = ${inv.json['invoiceId']}`)[0]!.payload;
    await internalLedger(f, 'POST', '/v1/stars/paid', { userId: u.id, telegramChargeId: `chg-${u.id}-pro`, invoicePayload: payload, totalAmount: inv.json['stars'] });
    expect((await internal('GET', `/internal/users/${u.id}/card`)).json.pro).toBe(true);
    for (const n of [1, 2, 3]) expect((await start(u.id, 'card_video', look, `vid-${u.id}-p${n}00001`)).json.charged).toBe(0);
    expect(await f.admin`select 1 from ledger.spend_log where user_id = ${u.id}`).toHaveLength(0);
  });
});

describe('ARCHA.64 K3: the sample before a paid animation', () => {
  it('a sample is free for anyone, comes as a small MP4 file; the Stars pack gives the 2 points of the full animation', async () => {
    const u = await signup(f, uid());
    const first = await start(u.id, 'card_video', look, `vid-${u.id}-0001`);
    expect(await finish(first.json.jobId)).toBe('done');   // the free one is used
    const s = await start(u.id, 'card_preview', look, `prv-${u.id}-0001`);
    expect(s.json).toMatchObject({ created: true, charged: 0 });
    expect(await finish(s.json.jobId)).toBe('done');
    expect((await internal('GET', `/internal/users/${u.id}/card/jobs/${s.json.jobId}/file`)).bytes.toString()).toBe('CARDPREVIEW');
    const poor = await start(u.id, 'card_video', look, `vid-${u.id}-0002`);
    expect([poor.status, poor.json.error]).toEqual([409, 'INSUFFICIENT_POINTS']);

    const inv = await internal('POST', `/internal/users/${u.id}/card/pack-invoice`, { pack: 'video', lang: 'uz' });
    expect([inv.status, inv.json.stars]).toEqual([200, 8]);
    const [row] = await f.admin<{ payload: string }[]>`select payload from ledger.invoices where user_id = ${u.id} and item_id = 'card_video_pack'`;
    expect((await internalLedger(f, 'POST', '/v1/stars/paid', { userId: u.id, telegramChargeId: `chg-${u.id}-vp`, invoicePayload: row!.payload, totalAmount: 8 })).json).toMatchObject({ duplicate: false, kind: 'points_pack', balance: 2 });
    const full = await start(u.id, 'card_video', look, `vid-${u.id}-0003`);
    expect(full.json).toMatchObject({ created: true, charged: 2 });
    expect(await balanceOf(f, u.id)).toBe(0);
    await expectLedgerInvariants(f, [u.id]);
  });
});

describe('ARCHA.64 K7: the AI portrait', () => {
  it('a selfie is stored, the portrait job costs 6 points and is drawn by the worker from that selfie; the Stars pack gives the 6 points; another person cannot use the selfie', async () => {
    const u = await signup(f, uid()); const other = await signup(f, uid());
    const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(3000, 3)]).toString('base64');
    const up = await internal('POST', `/internal/users/${u.id}/card/selfie`, { image: jpg });
    expect(up.status).toBe(201);
    const body = (ref: string, key: string) => ({ style: 'oil', ref, language: 'uz', idempotencyKey: key });
    const poor = await internal('POST', `/internal/users/${u.id}/card/portrait`, body(up.json.ref, `prt-${u.id}-0001`));
    expect([poor.status, poor.json.error]).toEqual([409, 'INSUFFICIENT_POINTS']);
    expect((await internal('POST', `/internal/users/${other.id}/card/portrait`, body(up.json.ref, `prt-${other.id}-0001`))).status).toBe(404);

    const inv = await internal('POST', `/internal/users/${u.id}/card/pack-invoice`, { pack: 'portrait', lang: 'uz' });
    expect([inv.status, inv.json.stars]).toEqual([200, 25]);
    const [row] = await f.admin<{ payload: string }[]>`select payload from ledger.invoices where user_id = ${u.id} and item_id = 'ai_portrait_pack'`;
    expect((await internalLedger(f, 'POST', '/v1/stars/paid', { userId: u.id, telegramChargeId: `chg-${u.id}-pt`, invoicePayload: row!.payload, totalAmount: 25 })).json).toMatchObject({ kind: 'points_pack', balance: 6 });
    const r = await internal('POST', `/internal/users/${u.id}/card/portrait`, body(up.json.ref, `prt-${u.id}-0002`));
    expect(r.json).toMatchObject({ created: true, charged: 6 });
    expect(await finish(r.json.jobId)).toBe('done');
    expect(await balanceOf(f, u.id)).toBe(0);
    await expectLedgerInvariants(f, [u.id]);
  });
});
