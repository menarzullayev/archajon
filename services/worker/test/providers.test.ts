// The provider clients against a fake fetch: request shape, parsing, errors, and that the API key never leaves a header.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { anthropicLlm, geminiLlm, geminiVideo, openaiImage, openaiLlm } from '../src/providers.js';

const KEY = 'sk-SECRET-KEY-123';
type Seen = { url: string; init: RequestInit };
function fake(answers: (Response | ((s: Seen) => Response))[]) {
  const seen: Seen[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const s = { url: String(url), init }; seen.push(s);
    const a = answers.shift(); if (!a) throw new Error('unexpected extra request');
    return typeof a === 'function' ? a(s) : a;
  });
  return seen;
}
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });
const hdr = (s: Seen, name: string) => (s.init.headers as Record<string, string>)[name];
afterEach(() => vi.unstubAllGlobals());

describe('language models', () => {
  it('OpenAI: key in the Authorization header only, the language and topic in the prompt, text from the first choice', async () => {
    const seen = fake([json({ choices: [{ message: { content: 'Salom, yangi yil!' } }] })]);
    expect(await openaiLlm(KEY).generate({ prompt: 'qor', language: 'uz' })).toEqual({ text: 'Salom, yangi yil!' });
    expect(seen[0]!.url).toBe('https://api.openai.com/v1/chat/completions');
    expect(hdr(seen[0]!, 'authorization')).toBe(`Bearer ${KEY}`);
    const body = JSON.parse(String(seen[0]!.init.body));
    expect(body.messages[0].content).toContain('Uzbek (Latin script)');
    expect(body.messages[0].content).toContain('qor');
    expect(String(seen[0]!.init.body)).not.toContain(KEY);
    expect(seen[0]!.url).not.toContain(KEY);
    expect(Object.values(seen[0]!.init.headers as Record<string, string>).filter((v) => v.includes(KEY))).toHaveLength(1);   // exactly one header carries the key
  });
  it('Gemini: key in x-goog-api-key, text parts joined', async () => {
    const seen = fake([json({ candidates: [{ content: { parts: [{ text: 'a ' }, { text: 'b' }] } }] })]);
    expect(await geminiLlm(KEY).generate({ prompt: 'snow', language: 'en' })).toEqual({ text: 'a b' });
    expect(hdr(seen[0]!, 'x-goog-api-key')).toBe(KEY);
    expect(seen[0]!.url).not.toContain(KEY);
  });
  it('Anthropic: key in x-api-key only, version header set, wish prompt, text from the content blocks', async () => {
    const seen = fake([json({ content: [{ type: 'text', text: 'Yangi ' }, { type: 'text', text: 'yilingiz muborak!' }] })]);
    expect(await anthropicLlm(KEY).generate({ prompt: 'mother', language: 'uz', task: 'wish' })).toEqual({ text: 'Yangi yilingiz muborak!' });
    expect(seen[0]!.url).toBe('https://api.anthropic.com/v1/messages');
    expect(hdr(seen[0]!, 'x-api-key')).toBe(KEY);
    expect(hdr(seen[0]!, 'anthropic-version')).toBe('2023-06-01');
    const body = JSON.parse(String(seen[0]!.init.body));
    expect(body.messages[0].content).toContain('Uzbek (Latin script)');
    expect(body.messages[0].content).toContain('their mother');
    expect(String(seen[0]!.init.body)).not.toContain(KEY);
    expect(seen[0]!.url).not.toContain(KEY);
    expect(Object.values(seen[0]!.init.headers as Record<string, string>).filter((v) => v.includes(KEY))).toHaveLength(1);   // exactly one header carries the key
  });
  it('Anthropic: non-text content blocks are ignored', async () => {
    fake([json({ content: [{ type: 'thinking', text: 'hmm' }, { type: 'text', text: 'done' }] })]);
    expect(await anthropicLlm(KEY).generate({ prompt: 'x', language: 'en' })).toEqual({ text: 'done' });
  });
  it('an empty answer gives empty text (the runner then fails the job as "empty completion")', async () => {
    fake([json({}), json({}), json({})]);
    expect(await openaiLlm(KEY).generate({ prompt: 'x', language: 'ru' })).toEqual({ text: '' });
    expect(await geminiLlm(KEY).generate({ prompt: 'x', language: 'ru' })).toEqual({ text: '' });
    expect(await anthropicLlm(KEY).generate({ prompt: 'x', language: 'ru' })).toEqual({ text: '' });
  });
  it('Anthropic: an HTTP error becomes "provider HTTP <status>" without the key', async () => {
    fake([new Response('x'.repeat(500), { status: 401 })]);
    const e = await anthropicLlm(KEY).generate({ prompt: 'x', language: 'uz' }).catch((x: Error) => x);
    expect((e as Error).message).toMatch(/^provider HTTP 401: x{200}$/);
    expect((e as Error).message).not.toContain(KEY);
  });
  it('an HTTP error becomes "provider HTTP <status>: <start of body>" and the key is not in it', async () => {
    fake([new Response('x'.repeat(500), { status: 401 })]);
    const e = await openaiLlm(KEY).generate({ prompt: 'x', language: 'uz' }).catch((x: Error) => x);
    expect((e as Error).message).toMatch(/^provider HTTP 401: x{200}$/);
    expect((e as Error).message).not.toContain(KEY);
  });
});

describe('images', () => {
  it('without an input picture: generations endpoint, JSON body, bytes decoded from base64', async () => {
    const seen = fake([json({ data: [{ b64_json: Buffer.from('PNGBYTES').toString('base64') }] })]);
    const r = await openaiImage(KEY).generate({ prompt: 'a fox' });
    expect(Buffer.from(r.bytes).toString()).toBe('PNGBYTES');
    expect(r.ext).toBe('png');
    expect(seen[0]!.url).toBe('https://api.openai.com/v1/images/generations');
    expect(JSON.parse(String(seen[0]!.init.body))).toMatchObject({ prompt: 'a fox', size: '1024x1536' });
  });
  it('with an input picture: edits endpoint with a multipart body that carries the file', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'prov-'));
    try {
      writeFileSync(join(dir, 'in.jpg'), 'JPEGDATA');
      const seen = fake([json({ data: [{ b64_json: Buffer.from('X').toString('base64') }] })]);
      await openaiImage(KEY).generate({ prompt: 'edit', inputPath: join(dir, 'in.jpg') });
      expect(seen[0]!.url).toBe('https://api.openai.com/v1/images/edits');
      const form = seen[0]!.init.body as FormData;
      expect(form.get('prompt')).toBe('edit');
      expect(await (form.get('image') as Blob).text()).toBe('JPEGDATA');
      expect(hdr(seen[0]!, 'content-type')).toBeUndefined();   // fetch sets the multipart boundary itself
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('no image in the answer is an error', async () => {
    fake([json({ data: [] })]);
    await expect(openaiImage(KEY).generate({ prompt: 'x' })).rejects.toThrow('provider returned no image');
  });
});

describe('Gemini video (submit, poll, download)', () => {
  const op = (o: unknown) => json(o);
  it('submits, polls until done, then downloads the clip with the key in a header', async () => {
    const seen = fake([op({ name: 'operations/abc' }), op({ done: false }), op({ done: true, response: { generateVideoResponse: { generatedSamples: [{ video: { uri: 'https://files.example/v.mp4' } }] } } }), new Response(new Uint8Array([1, 2, 3]))]);
    const r = await geminiVideo(KEY, 'veo-test', 5000, 1).generate({ prompt: 'wave' });
    expect([...r.bytes]).toEqual([1, 2, 3]);
    expect(seen.map((s) => s.url)).toEqual([expect.stringContaining('/models/veo-test:predictLongRunning'), expect.stringContaining('/operations/abc'), expect.stringContaining('/operations/abc'), 'https://files.example/v.mp4']);
    for (const s of seen) { expect(s.url).not.toContain(KEY); expect(hdr(s, 'x-goog-api-key')).toBe(KEY); }
    expect(JSON.parse(String(seen[0]!.init.body)).instances[0]).toEqual({ prompt: 'wave' });
  });
  it('an input picture travels as base64 in the instance', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'prov-'));
    try {
      writeFileSync(join(dir, 'in.jpg'), 'PIC');
      const seen = fake([op({}), ]);
      await geminiVideo(KEY, 'm', 5000, 1).generate({ prompt: 'p', inputPath: join(dir, 'in.jpg') }).catch(() => {});
      expect(JSON.parse(String(seen[0]!.init.body)).instances[0].image).toEqual({ bytesBase64Encoded: Buffer.from('PIC').toString('base64'), mimeType: 'image/jpeg' });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('failure modes: no operation, provider error (message cut), no video in a finished operation, never finishing', async () => {
    fake([op({})]);
    await expect(geminiVideo(KEY, 'm', 5000, 1).generate({ prompt: 'p' })).rejects.toThrow('provider returned no operation');
    fake([op({ name: 'o/1' }), op({ done: true, error: { message: 'quota ' + 'z'.repeat(400) } })]);
    const e = await geminiVideo(KEY, 'm', 5000, 1).generate({ prompt: 'p' }).catch((x: Error) => x);
    expect((e as Error).message.startsWith('provider error: quota')).toBe(true);
    expect((e as Error).message.length).toBeLessThanOrEqual(230);
    fake([op({ name: 'o/1' }), op({ done: true, response: {} })]);
    await expect(geminiVideo(KEY, 'm', 5000, 1).generate({ prompt: 'p' })).rejects.toThrow('provider returned no video');
    fake([op({ name: 'o/1' }), ...Array.from({ length: 50 }, () => op({ done: false }))]);
    await expect(geminiVideo(KEY, 'm', 30, 5).generate({ prompt: 'p' })).rejects.toThrow('video generation timed out');
  });
});
