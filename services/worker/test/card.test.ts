// ARCHA.61: the chat card jobs: params, the three handlers, the wish cleaner, and a real render of the still and the clip.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import postgres from 'postgres';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { inject } from './inject.js';
import { CARD_DESIGN_IDS, CARD_KINDS, CARD_WISHES, CARD_WISH_MAX, LANGS } from '@archajon/shared';
import { COST_MICRO_USD } from '../src/costs.js';
import { cardWishText, selfiePath } from '../src/handlers.js';
import { ParamSchemas, parseParams } from '../src/params.js';
import { createRunner } from '../src/runner.js';
import { JPEG, config, enqueue, fakePorts, getJob, mediaDir } from './helpers.js';
import { STALE_SELFIE_HOURS, sweepExpiredFiles, sweepStaleSelfies } from '../src/files-sweep.js';
import { CARD_LAYOUT } from '../../../apps/video/src/brand.js';

const sql = postgres(inject('jobsUrl'), { max: 10 });
afterAll(() => sql.end());
let dir: string;
beforeEach(async () => { dir = mediaDir(); await sql`delete from jobs.outbox`; await sql`delete from jobs.jobs`; });
const look = { name: 'Aziza', recipientKind: 'mother', language: 'uz', design: 'classic', style: 'script', wish: "Onajon, mehringiz mening eng katta boyligim.", mark: true };
const run = async (kind: string, params: unknown, ports = fakePorts()) => {
  const id = await enqueue(sql, kind, params);
  await createRunner({ sql, ports: ports.ports, config: config(dir, 'w1') }).runOnce();
  return { id, job: await getJob(sql, id), calls: ports.calls };
};

describe('card params', () => {
  it('accept a full look for card_image and card_video, and kind plus language for card_wish', () => {
    expect(parseParams('card_image', look)).toEqual(look);
    expect(parseParams('card_video', { ...look, design: 'atlas', mark: false }).design).toBe('atlas');
    expect(parseParams('card_wish', { recipientKind: 'beloved', language: 'ar' })).toEqual({ recipientKind: 'beloved', language: 'ar' });
  });
  it.each([
    ['link as name', { ...look, name: 'a.com/x' }], ['empty name', { ...look, name: ' ' }], ['unknown design', { ...look, design: 'x' }], ['unknown style', { ...look, style: 'x' }],
    ['unknown kind', { ...look, recipientKind: 'boss' }], ['unknown language', { ...look, language: 'fr' }], ['empty wish', { ...look, wish: '' }], ['long wish', { ...look, wish: 'w'.repeat(CARD_WISH_MAX + 1) }],
    ['control char in wish', { ...look, wish: 'a\u0001b' }], ['mark missing', { name: look.name, recipientKind: look.recipientKind, language: look.language, design: look.design, style: look.style, wish: look.wish }],
    ['path param', { ...look, inputPath: '/etc/passwd' }],
  ])('card_image refuses %s', (_n, p) => { expect(() => parseParams('card_image', p)).toThrow(/invalid params/); });
  it('the sign-off line is optional (old jobs have none), may be null, and is plain text: no link, no @, no dot, at most 63 characters', () => {
    expect(parseParams('card_image', { ...look, signature: 'Hurmat bilan, Ali' }).signature).toBe('Hurmat bilan, Ali');
    expect(parseParams('card_image', { ...look, signature: 'مع خالص التقدير، ليلى' }).signature).toBe('مع خالص التقدير، ليلى');
    expect(parseParams('card_video', { ...look, signature: null }).signature).toBeNull();
    for (const bad of ['', '@ali', 'ali.com', 'a/b', 'https://x', '1abc', 'a'.repeat(64), 'a\nb']) expect(() => parseParams('card_image', { ...look, signature: bad }), bad).toThrow(/invalid params/);
  });
  it('card_preview takes the look of card_video, nothing else', () => {
    expect(parseParams('card_preview', look)).toEqual(look);
    for (const bad of [{ ...look, design: 'x' }, { ...look, name: 'a.com' }, { ...look, extra: 1 }, { name: 'Ali' }]) expect(() => parseParams('card_preview', bad)).toThrow(/invalid params/);
  });
  it('card_portrait takes a prompt and a selfie path (both required) and nothing else, like ai_image with a selfie', () => {
    expect(parseParams('card_portrait', { prompt: 'x', inputPath: 'sf-1-a.jpg' })).toEqual({ prompt: 'x', inputPath: 'sf-1-a.jpg' });
    for (const bad of [{ prompt: 'x' }, { inputPath: 'sf-1-a.jpg' }, { prompt: '', inputPath: 'a' }, { prompt: 'x'.repeat(501), inputPath: 'a' }, { prompt: 'x', inputPath: 'a', extra: 1 }, { prompt: 'x', inputPath: 'a\0b' }])
      expect(() => parseParams('card_portrait', bad)).toThrow(/invalid params/);
  });
  it('card_fonts takes a name, a design and a language, nothing else', () => {
    expect(parseParams('card_fonts', { name: 'Aziza', design: 'suzani', language: 'kk' })).toEqual({ name: 'Aziza', design: 'suzani', language: 'kk' });
    for (const bad of [{ name: 'a.com', design: 'neon', language: 'uz' }, { name: 'Ali', design: 'x', language: 'uz' }, { name: 'Ali', design: 'neon', language: 'uz', wish: 'x' }, { name: 'Ali', design: 'neon', language: 'uz', style: 'bold' }])
      expect(() => parseParams('card_fonts', bad)).toThrow(/invalid params/);
  });
  it('card_wish refuses a name or a prompt (the wish is for a kind of person, never about one)', () => {
    expect(() => parseParams('card_wish', { recipientKind: 'friend', language: 'uz', name: 'Ali' })).toThrow();
    expect(() => parseParams('card_wish', { recipientKind: 'friend', language: 'uz', prompt: 'x' })).toThrow();
  });
  it('the video composition knows every design and the sheet has a picture for each', () => {
    for (const d of CARD_DESIGN_IDS) {
      expect(CARD_LAYOUT[d], d).toBeDefined();
      expect(existsSync(join(import.meta.dirname, '../../../apps/video/public/designs', `${d}.jpg`)), d).toBe(true);
    }
    expect(Object.keys(CARD_LAYOUT).sort()).toEqual([...CARD_DESIGN_IDS].sort());
    expect(Object.keys(ParamSchemas)).toEqual(expect.arrayContaining(['card_image', 'card_video', 'card_wish']));
  });
});

describe('card handlers', () => {
  it('card_image: draws a PNG named by the job id, records its size, no temp file is left', async () => {
    const { id, job, calls } = await run('card_image', look);
    expect(job.state).toBe('done');
    expect(job.result).toMatchObject({ file: `out/${id}.png`, bytes: 3 });
    expect(Number(job.cost_micro_usd)).toBe(COST_MICRO_USD.card_image);
    expect(readFileSync(join(dir, 'out', `${id}.png`), 'utf8')).toBe('PNG');
    expect(readdirSync(join(dir, 'out')).filter((f) => f.endsWith('.tmp'))).toEqual([]);
    expect(calls.card).toMatchObject([['still', look]]);
  });
  it('card_video: an MP4 named by the job id with frames and fps', async () => {
    const { id, job, calls } = await run('card_video', look);
    expect(job.result).toMatchObject({ file: `out/${id}.mp4`, frames: 180, videoFps: 30 });
    expect(Number(job.cost_micro_usd)).toBe(COST_MICRO_USD.card_video);
    expect(calls.card[0]).toMatchObject(['video', { design: 'classic' }]);
  });
  it('card_preview: a small MP4 named by the job id, with frames and fps, counted as cheaper than the full video', async () => {
    const { id, job, calls } = await run('card_preview', look);
    expect(job.state).toBe('done');
    expect(job.result).toMatchObject({ file: `out/${id}.mp4`, frames: 105, videoFps: 30 });
    expect(Number(job.cost_micro_usd)).toBe(COST_MICRO_USD.card_preview);
    expect(COST_MICRO_USD.card_preview).toBeGreaterThan(0);
    expect(COST_MICRO_USD.card_preview).toBeLessThan(COST_MICRO_USD.card_video);
    expect(calls.card[0]).toMatchObject(['preview', { design: 'classic' }]);
    expect(readdirSync(join(dir, 'out')).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });
  it('card_portrait: the image provider is asked with the prompt and the selfie path inside MEDIA_DIR/inputs (checked by the scanner), the result is a file named by the job id', async () => {
    mkdirSync(join(dir, 'inputs'), { recursive: true });
    writeFileSync(join(dir, 'inputs', 'sf-4242-11111111-2222-4333-8444-555555555555.jpg'), JPEG);
    const ports = fakePorts();
    const { id, job } = await run('card_portrait', { prompt: 'an anime portrait', inputPath: 'sf-4242-11111111-2222-4333-8444-555555555555.jpg' }, ports);
    expect(job.state).toBe('done');
    expect(job.result).toMatchObject({ file: `out/${id}.png` });
    expect(ports.calls.image).toMatchObject([{ prompt: 'an anime portrait', inputPath: join(dir, 'inputs', 'sf-4242-11111111-2222-4333-8444-555555555555.jpg') }]);
    expect(Number(job.cost_micro_usd)).toBe(COST_MICRO_USD.card_portrait);
    expect(COST_MICRO_USD.card_portrait).toBe(COST_MICRO_USD.ai_image);
    expect(ports.calls.video).toEqual([]);
  });
  it('card_portrait with a path that escapes inputs or a missing file fails at once (the points go back) and never calls the provider', async () => {
    const ports = fakePorts();
    for (const inputPath of ['../secret.jpg', 'sf-1-missing.jpg']) {
      const { job } = await run('card_portrait', { prompt: 'x', inputPath }, ports);
      expect(job.state, inputPath).toBe('failed');
    }
    expect(ports.calls.image).toEqual([]);
  });
  it('card_fonts: a PNG named by the job id, drawn by the collage port with the name, design and language only', async () => {
    const { id, job, calls } = await run('card_fonts', { name: 'Aziza', design: 'neon', language: 'tr' });
    expect(job.state).toBe('done');
    expect(job.result).toMatchObject({ file: `out/${id}.png`, bytes: 3 });
    expect(Number(job.cost_micro_usd)).toBe(COST_MICRO_USD.card_fonts);
    expect(COST_MICRO_USD.card_fonts).toBeGreaterThan(0);   // a still of the video bundle is not free: the cost report must count it
    expect(calls.card).toMatchObject([['fonts', { name: 'Aziza', design: 'neon', language: 'tr' }]]);
    expect(readdirSync(join(dir, 'out')).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });
  it('card_designs: a PNG named by the job id, drawn from the 12 designs with the Stars price; no params', async () => {
    const { id, job, calls } = await run('card_designs', {});
    expect(job.state).toBe('done');
    expect(job.result).toMatchObject({ file: `out/${id}.png`, bytes: 3 });
    expect(COST_MICRO_USD.card_designs).toBeGreaterThan(0);
    const req = (calls.card[0] as unknown as [string, { designs: Array<{ id: string; premium: boolean }>; stars: number }])[1];
    expect(req.designs).toHaveLength(12);
    expect(req.designs.filter((d) => d.premium).map((d) => d.id)).toEqual(['gold', 'atlas', 'diamond', 'neon', 'aurora', 'suzani'].filter((id) => req.designs.some((d) => d.id === id && d.premium)));
    expect(req.stars).toBe(12);
    expect(() => parseParams('card_designs', { name: 'Aziza' })).toThrow(/invalid params/);
  });
  it('card_wish: asks the language model for ONE wish for the kind (not a poem), stores the cleaned text', async () => {
    const ports = fakePorts();
    ports.ports.llm = { generate: async (r) => { ports.calls.llm.push(r); return { text: '  "Yangi yil muborak, aziz do\'stim!"\n' }; } };
    const { job, calls } = await run('card_wish', { recipientKind: 'friend', language: 'uz' }, ports);
    expect(job.result.text).toBe("Yangi yil muborak, aziz do'stim!");
    expect(calls.llm).toEqual([{ prompt: 'friend', language: 'uz', task: 'wish' }]);
    expect(Number(job.cost_micro_usd)).toBe(COST_MICRO_USD.card_wish);
  });
  it('card_wish with an empty completion fails the job (and so gets the points back)', async () => {
    const ports = fakePorts();
    ports.ports.llm = { generate: async () => ({ text: '  "" ' }) };
    const { job } = await run('card_wish', { recipientKind: 'friend', language: 'uz' }, ports);
    expect(job.state).not.toBe('done');
  });
  it('a render that throws leaves no file and no temp file', async () => {
    const { id, job } = await run('card_image', look, fakePorts({ fail: 'chrome crashed' }));
    expect(job.state).not.toBe('done');
    expect(existsSync(join(dir, 'out', `${id}.png`))).toBe(false);
    expect(readdirSync(join(dir, 'out'))).toEqual([]);
  });
  it('invalid params fail at once without calling a port', async () => {
    const { job, calls } = await run('card_image', { ...look, design: 'comic' });
    expect(job.state).toBe('failed');
    expect(calls.card).toEqual([]);
  });
});

describe('cardWishText', () => {
  it('strips quotes, line breaks and control characters', () => {
    expect(cardWishText('«Salom\n\nYangi\tyil!\u0007»')).toBe('Salom Yangi yil!');
    expect(cardWishText(' “Happy New Year” ')).toBe('Happy New Year');
  });
  it('keeps a short wish whole, cuts a long one at the last sentence end, or at the limit when there is none', () => {
    const s = 'Bu juda yaxshi tilak. ';
    const long = s.repeat(20);
    const cut = cardWishText(long);
    expect([...cut].length).toBeLessThanOrEqual(CARD_WISH_MAX);
    expect(cut.endsWith('.')).toBe(true);
    expect([...cardWishText('x'.repeat(500))].length).toBe(CARD_WISH_MAX);
  });
  it('an empty or quote-only answer is empty (unusable)', () => {
    expect(cardWishText('  ')).toBe('');
    expect(cardWishText('""')).toBe('');
  });
  it('every hand-written wish passes through unchanged', () => {
    for (const l of LANGS) for (const k of CARD_KINDS) for (const w of CARD_WISHES[l][k]) expect(cardWishText(w), `${l}.${k}`).toBe(w);
  });
});

async function browserReady(): Promise<string | null> {
  try { await (await import('@remotion/renderer')).ensureBrowser(); return null; } catch (e) { return `chrome-headless-shell unavailable: ${(e as Error).message.slice(0, 200)}`; }
}
describe('real card render (needs chrome-headless-shell)', () => {
  it('draws a 1024x1536 PNG in every script, and a 6 s 720x1080 clip with a sound track', { timeout: 300_000 }, async (ctx) => {
    const reason = await browserReady();
    if (reason) return ctx.skip(reason);
    const { remotionCard } = await import('../src/render.js');
    const out = mkdtempSync(join(tmpdir(), 'archajon-card-'));
    const port = remotionCard();
    const t0 = performance.now();
    const samples = [
      { ...look, wish: CARD_WISHES.uz.mother[0]!, signature: 'Hurmat bilan, Sardor' },
      { ...look, name: 'Александр', language: 'ru', design: 'night', style: 'classic', wish: CARD_WISHES.ru.friend[0]! },
      { ...look, name: 'ليلى', language: 'ar', design: 'gold', style: 'bold', wish: CARD_WISHES.ar.beloved[0]!, mark: false },
    ];
    for (const [i, s] of samples.entries()) {
      const f = join(out, `s${i}.png`);
      await port.still({ ...s, outPath: f });
      const b = readFileSync(f);
      expect([b.readUInt32BE(16), b.readUInt32BE(20)]).toEqual([1024, 1536]);   // IHDR width, height
      expect(b.length).toBeGreaterThan(50_000);
    }
    const col = join(out, 'fonts.png');
    await port.fonts({ name: "G'ayrat", design: 'aurora', language: 'uz', outPath: col });
    const cb = readFileSync(col);
    expect([cb.readUInt32BE(16), cb.readUInt32BE(20)]).toEqual([1024, 1536]);
    const pv = join(out, 'preview.mp4');
    const pr = await port.preview({ ...samples[0]!, outPath: pv });
    expect(pr).toEqual({ frames: 105, fps: 30 });
    expect(readFileSync(pv).subarray(0, 64).toString('latin1')).toContain('ftyp');
    expect(statSync(pv).size).toBeLessThan(400_000);   // a sample: small on purpose
    const mp4 = join(out, 'clip.mp4');
    const r = await port.video({ ...samples[0]!, outPath: mp4 });
    expect(r).toEqual({ frames: 180, fps: 30 });
    expect(statSync(mp4).size).toBeGreaterThan(100_000);
    const head = readFileSync(mp4).subarray(0, 64).toString('latin1');
    expect(head).toContain('ftyp');
    console.log(`card render: 3 stills + 1 collage + 1 sample + 1 clip in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
    rmSync(out, { recursive: true, force: true });
  });
});

describe('ARCHA.64 K7: selfies nobody used are swept', () => {
  const REF = (n: number) => `sf-4242-11111111-2222-4333-8444-5555555555${String(n).padStart(2, '0')}.jpg`;
  it('removes only card selfies older than the window; a fresh one, a file of another feature and a folder stay', async () => {
    const root = mkdtempSync(join(tmpdir(), 'archajon-selfie-'));
    mkdirSync(join(root, 'inputs', 'sf-1-folder'), { recursive: true });
    const put = (name: string, ageH: number) => { const p = join(root, 'inputs', name); writeFileSync(p, 'x'); const t = (Date.now() - ageH * 3_600_000) / 1000; utimesSync(p, t, t); };
    put(REF(1), STALE_SELFIE_HOURS + 1); put(REF(2), STALE_SELFIE_HOURS - 1); put('other-feature.jpg', 500); put('sf-4242-nonsense.jpg', 500);
    expect(await sweepStaleSelfies(root)).toBe(1);
    expect(readdirSync(join(root, 'inputs')).sort()).toEqual([REF(2), 'other-feature.jpg', 'sf-1-folder', 'sf-4242-nonsense.jpg'].sort());
    expect(STALE_SELFIE_HOURS).toBe(48);
    expect(await sweepStaleSelfies(join(root, 'nothing'))).toBe(0);   // no inputs folder yet
    rmSync(root, { recursive: true, force: true });
  });
});

describe('ARCHA.64 K7: a portrait job knows its selfie (the janitor and the scanner use the path)', () => {
  it('selfiePath resolves the input of card_portrait inside MEDIA_DIR/inputs and nothing for a path that escapes it', () => {
    expect(selfiePath('/media', 'card_portrait', { prompt: 'x', inputPath: 'sf-1-a.jpg' })).toBe(resolve('/media', 'inputs', 'sf-1-a.jpg'));
    expect(selfiePath('/media', 'card_portrait', { prompt: 'x', inputPath: '../secret' })).toBeUndefined();
    expect(selfiePath('/media', 'card_image', look)).toBeUndefined();
  });
  it('the janitor pass (sweepExpiredFiles) also sweeps the stale selfies, and counts them', async () => {
    const root = mkdtempSync(join(tmpdir(), 'archajon-selfie2-'));
    mkdirSync(join(root, 'inputs'), { recursive: true });
    const p = join(root, 'inputs', 'sf-4242-11111111-2222-4333-8444-555555555555.jpg');
    writeFileSync(p, 'x'); const t = (Date.now() - 100 * 3_600_000) / 1000; utimesSync(p, t, t);
    const port = { query: async () => [] } as never;
    expect(await sweepExpiredFiles({ port, sql: undefined as never, mediaDir: root, log: () => {} } as never)).toBe(1);
    expect(existsSync(p)).toBe(false);
    rmSync(root, { recursive: true, force: true });
  });
});
