import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { inject } from './inject.js';
import { PermanentError } from '../src/params.js';
import { DEFAULT_INPUT_OPTIONS, detectMime, inspectBytes, scanJobInput, scanPendingInputs } from '../src/scan.js';
import { JPEG, enqueue, mediaDir } from './helpers.js';

const sql = postgres(inject('jobsUrl'), { max: 5 });
afterAll(() => sql.end());
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('png body')]);
const opts = DEFAULT_INPUT_OPTIONS;

describe('inspectBytes', () => {
  it('recognises the real type from magic bytes, not from a name', () => {
    expect(detectMime(JPEG)).toBe('image/jpeg');
    expect(detectMime(PNG)).toBe('image/png');
    expect(detectMime(Buffer.from('RIFF....WEBPVP8 '))).toBe('image/webp');
    expect(detectMime(Buffer.from('MZ\x90\x00'))).toBeNull();            // Windows executable
    expect(detectMime(Buffer.from('%PDF-1.7'))).toBeNull();
    expect(detectMime(Buffer.from('<html>'))).toBeNull();
  });
  it('passes a plain picture and reports hash, size and the honest note', async () => {
    const v = await inspectBytes(JPEG, opts);
    expect(v).toMatchObject({ status: 'clean', mime: 'image/jpeg', bytes: JPEG.byteLength });
    expect(v.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(v.note).toContain('no antivirus engine');
  });
  it.each([
    ['empty', Buffer.alloc(0), 'empty'],
    ['too large', Buffer.concat([JPEG, Buffer.alloc(opts.maxBytes)]), 'larger than'],
    ['an executable renamed to .jpg', Buffer.from('MZ\x90\x00 pretend exe'), 'unsupported'],
    ['a script hidden after a JPEG header', Buffer.concat([JPEG, Buffer.from('<?php system($_GET[1]); ?>')]), 'script'],
    ['an svg/html payload behind a PNG header', Buffer.concat([PNG, Buffer.from('<script>alert(1)</script>')]), 'script'],
    ['a video where only pictures are allowed', Buffer.from('\0\0\0\x18ftypmp42'), 'not allowed'],
  ])('blocks %s', async (_n, bytes, why) => {
    const v = await inspectBytes(bytes, opts);
    expect(v.status).toBe('blocked');
    expect(v.note).toContain(why);
  });
  it('a plugged-in engine decides last: infected means blocked, clean means clean without the "no engine" note', async () => {
    expect((await inspectBytes(JPEG, { ...opts, engine: async () => ({ infected: true, name: 'Eicar-Test' }) })).note).toBe('engine: Eicar-Test');
    expect((await inspectBytes(JPEG, { ...opts, engine: async () => ({ infected: false }) })).note).toBeNull();
  });
});

let dir: string;
beforeEach(async () => { dir = mediaDir(); await sql`delete from jobs.job_inputs`; await sql`delete from jobs.jobs`; });
const put = (name: string, bytes: Uint8Array) => writeFileSync(join(dir, 'inputs', name), bytes);
const row = async (path: string) => (await sql`select * from jobs.job_inputs where path = ${path}`)[0];

describe('scanJobInput', () => {
  it('records a clean verdict and keeps the file', async () => {
    const id = await enqueue(sql, 'ai_image', { prompt: 'x', inputPath: 'a.jpg' });
    put('a.jpg', JPEG);
    await scanJobInput(sql, { jobId: id, relPath: 'a.jpg', mediaDir: dir });
    expect(await row('a.jpg')).toMatchObject({ scan_status: 'clean', mime: 'image/jpeg' });
    expect(existsSync(join(dir, 'inputs', 'a.jpg'))).toBe(true);
  });
  it('blocks, deletes the file and fails permanently; the same bytes are refused next time even if they look fine', async () => {
    const id = await enqueue(sql, 'ai_image', { prompt: 'x', inputPath: 'bad.jpg' });
    put('bad.jpg', Buffer.concat([JPEG, Buffer.from('<script>x</script>')]));
    await expect(scanJobInput(sql, { jobId: id, relPath: 'bad.jpg', mediaDir: dir })).rejects.toBeInstanceOf(PermanentError);
    expect(existsSync(join(dir, 'inputs', 'bad.jpg'))).toBe(false);
    expect(await row('bad.jpg')).toMatchObject({ scan_status: 'blocked' });
    // the blocked hash is remembered: the same content passes content checks only when the engine says clean, but the hash list wins
    const hash = (await row('bad.jpg'))!.sha256 as string;
    const id2 = await enqueue(sql, 'ai_image', { prompt: 'x', inputPath: 'again.jpg' });
    put('again.jpg', Buffer.concat([JPEG, Buffer.from('<script>x</script>')]));
    await expect(scanJobInput(sql, { jobId: id2, relPath: 'again.jpg', mediaDir: dir })).rejects.toThrow(/input rejected/);
    expect((await row('again.jpg'))!.sha256).toBe(hash);
  });
  it('a hash blocked earlier stops an otherwise clean-looking file', async () => {
    const id = await enqueue(sql, 'ai_image', { prompt: 'x', inputPath: 'p.jpg' });
    put('p.jpg', JPEG);
    const v = await inspectBytes(JPEG, opts);
    await sql`insert into jobs.job_inputs(job_id, path, expires_at, bytes, mime, sha256, scan_status, scanned_at) values (${id}, 'old.jpg', now() + interval '1 hour', 10, 'image/jpeg', ${v.sha256}, 'blocked', now())`;
    await expect(scanJobInput(sql, { jobId: id, relPath: 'p.jpg', mediaDir: dir })).rejects.toThrow(/blocked before/);
  });
  it('a missing file is a permanent error', async () => {
    const id = await enqueue(sql, 'ai_image', { prompt: 'x', inputPath: 'gone.jpg' });
    await expect(scanJobInput(sql, { jobId: id, relPath: 'gone.jpg', mediaDir: dir })).rejects.toThrow('input file missing');
  });
  it('rejects a path that escapes the inputs folder', async () => {
    const id = await enqueue(sql, 'ai_image', { prompt: 'x', inputPath: '../x.jpg' });
    await expect(scanJobInput(sql, { jobId: id, relPath: '../x.jpg', mediaDir: dir })).rejects.toThrow('path escapes');
  });
});

describe('scanPendingInputs', () => {
  it('decides rows registered as pending: clean stays, bad and missing are blocked and removed', async () => {
    mkdirSync(join(dir, 'inputs'), { recursive: true });
    const id = await enqueue(sql, 'ai_image', { prompt: 'x', inputPath: 'a.jpg' });
    put('ok.png', PNG); put('evil.jpg', Buffer.concat([JPEG, Buffer.from('<?php ?>')]));
    for (const p of ['ok.png', 'evil.jpg', 'missing.jpg']) await sql`insert into jobs.job_inputs(job_id, path, expires_at) values (${id}, ${p}, now() + interval '1 hour')`;
    expect(await scanPendingInputs(sql, { mediaDir: dir })).toBe(3);
    expect((await row('ok.png'))!.scan_status).toBe('clean');
    expect((await row('evil.jpg'))!.scan_status).toBe('blocked');
    expect(existsSync(join(dir, 'inputs', 'evil.jpg'))).toBe(false);
    const missing = (await row('missing.jpg'))!;
    expect([missing.scan_status, missing.sha256, missing.bytes]).toEqual(['blocked', null, null]);
    expect(await scanPendingInputs(sql, { mediaDir: dir })).toBe(0);
  });
  it('two scanners at once never take the same row', async () => {
    const id = await enqueue(sql, 'ai_image', { prompt: 'x', inputPath: 'a.jpg' });
    for (let i = 0; i < 8; i++) { put(`f${i}.jpg`, JPEG); await sql`insert into jobs.job_inputs(job_id, path, expires_at) values (${id}, ${`f${i}.jpg`}, now() + interval '1 hour')`; }
    const [a, b] = await Promise.all([scanPendingInputs(sql, { mediaDir: dir, limit: 8 }), scanPendingInputs(sql, { mediaDir: dir, limit: 8 })]);
    expect(a + b).toBe(8);
  });
});
