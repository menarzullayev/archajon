import { readFile } from 'node:fs/promises';
import type { ImagePort, LlmPort, VideoPort } from './ports.js';

// Thin HTTPS clients. Tests run them against a fake fetch (request shape, parsing, errors); they have NOT been exercised against the live APIs.
// Keys come from the caller (env) and are only ever placed in request headers, never in errors or logs.

const OPENAI = 'https://api.openai.com/v1';
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta';
const ANTHROPIC = 'https://api.anthropic.com/v1';

async function call(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`provider HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res;
}

const LANG_NAME: Record<string, string> = { uz: 'Uzbek (Latin script)', ru: 'Russian', en: 'English', kk: 'Kazakh (Cyrillic script)', tg: 'Tajik (Cyrillic script)', tr: 'Turkish', ar: 'Modern Standard Arabic (Arabic script, right to left)' };
const WHO: Record<string, string> = { friend: 'a friend', mother: 'their mother', father: 'their father', teacher: 'a teacher', colleague: 'a colleague', beloved: 'their beloved', family: 'their family' };
const poemPrompt = (p: { prompt: string; language: string; task?: 'wish' }) =>
  p.task === 'wish'
    ? `Write ONE short, warm, sincere New Year wish for a greeting card to ${WHO[p.prompt] ?? 'a loved one'}, in ${LANG_NAME[p.language]}: one or two sentences, at most 200 characters. No names, no hashtags, no emoji, no quotation marks, no links. Output only the wish.`
    : `Write a short, warm New Year poem (4-8 lines) in ${LANG_NAME[p.language]}. Topic: ${p.prompt}. Output only the poem.`;

export function openaiLlm(apiKey: string, model = 'gpt-4o-mini'): LlmPort {
  return {
    async generate(req) {
      const res = await call(`${OPENAI}/chat/completions`, {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model, messages: [{ role: 'user', content: poemPrompt(req) }], max_tokens: 400 }),
      }, 60_000);
      const j = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      return { text: j.choices?.[0]?.message?.content ?? '' };
    },
  };
}

export function anthropicLlm(apiKey: string, model = 'claude-haiku-5-5'): LlmPort {
  return {
    async generate(req) {
      const res = await call(`${ANTHROPIC}/messages`, {
        method: 'POST',
        headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model, max_tokens: 400, messages: [{ role: 'user', content: poemPrompt(req) }] }),
      }, 60_000);
      const j = (await res.json()) as { content?: Array<{ type?: string; text?: string }> };
      return { text: j.content?.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('') ?? '' };
    },
  };
}

export function geminiLlm(apiKey: string, model = 'gemini-2.0-flash'): LlmPort {
  return {
    async generate(req) {
      const res = await call(`${GEMINI}/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'x-goog-api-key': apiKey, 'content-type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: poemPrompt(req) }] }] }),
      }, 60_000);
      const j = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
      return { text: j.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '' };
    },
  };
}

export function openaiImage(apiKey: string, model = 'gpt-image-1'): ImagePort {
  return {
    async generate({ prompt, inputPath }) {
      const auth = { authorization: `Bearer ${apiKey}` };
      let res: Response;
      if (inputPath) {
        const form = new FormData();
        form.set('model', model);
        form.set('prompt', prompt);
        form.set('image', new Blob([new Uint8Array(await readFile(inputPath))], { type: 'image/jpeg' }), 'input.jpg');
        res = await call(`${OPENAI}/images/edits`, { method: 'POST', headers: auth, body: form }, 180_000);
      } else {
        res = await call(`${OPENAI}/images/generations`, {
          method: 'POST',
          headers: { ...auth, 'content-type': 'application/json' },
          body: JSON.stringify({ model, prompt, size: '1024x1536' }),
        }, 180_000);
      }
      const b64 = ((await res.json()) as { data?: Array<{ b64_json?: string }> }).data?.[0]?.b64_json;
      if (!b64) throw new Error('provider returned no image');
      return { bytes: Buffer.from(b64, 'base64'), ext: 'png' };
    },
  };
}

/** Gemini Veo long-running generation: submit, poll the operation, download the clip. */
export function geminiVideo(apiKey: string, model = 'veo-3.0-generate-001', maxWaitMs = 8 * 60_000, pollMs = 10_000): VideoPort {
  const headers = { 'x-goog-api-key': apiKey, 'content-type': 'application/json' };
  return {
    async generate({ prompt, inputPath }) {
      const instance: Record<string, unknown> = { prompt };
      if (inputPath) instance.image = { bytesBase64Encoded: (await readFile(inputPath)).toString('base64'), mimeType: 'image/jpeg' };
      const start = await call(`${GEMINI}/models/${model}:predictLongRunning`, { method: 'POST', headers, body: JSON.stringify({ instances: [instance] }) }, 60_000);
      const { name } = (await start.json()) as { name?: string };
      if (!name) throw new Error('provider returned no operation');
      const deadline = Date.now() + maxWaitMs;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, pollMs));
        const op = (await (await call(`${GEMINI}/${name}`, { headers }, 30_000)).json()) as {
          done?: boolean;
          error?: { message?: string };
          response?: { generateVideoResponse?: { generatedSamples?: Array<{ video?: { uri?: string } }> } };
        };
        if (!op.done) continue;
        if (op.error) throw new Error(`provider error: ${(op.error.message ?? '').slice(0, 200)}`);
        const uri = op.response?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri;
        if (!uri) throw new Error('provider returned no video');
        return { bytes: new Uint8Array(await (await call(uri, { headers: { 'x-goog-api-key': apiKey } }, 120_000)).arrayBuffer()) };
      }
      throw new Error('video generation timed out');
    },
  };
}
