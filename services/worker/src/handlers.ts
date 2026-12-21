import { randomBytes } from 'node:crypto';
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CARD_DESIGN_STARS, CARD_DESIGNS, CARD_WISH_MAX } from '@archajon/shared';
import { PermanentError, parseParams, resolveInside, type JobKind } from './params.js';
import type { Ports } from './ports.js';

export const INPUT_SUBDIR = 'inputs';
export const OUT_SUBDIR = 'out';

export const inputsDir = (mediaDir: string) => join(mediaDir, INPUT_SUBDIR);

/** Output names derive from the job id only (a uuid from the DB, never from user input). */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function outPaths(mediaDir: string, jobId: string, ext: string) {
  if (!UUID.test(jobId)) throw new PermanentError('bad job id');
  const rel = `${OUT_SUBDIR}/${jobId}.${ext}`;
  const final = join(mediaDir, OUT_SUBDIR, `${jobId}.${ext}`);
  return { rel, final, tmp: `${final}.${process.pid}.${randomBytes(4).toString('hex')}.tmp` };
}

/** The selfie path of a job, validated to lie inside MEDIA_DIR/inputs; undefined if the job has none or params are invalid. */
export function selfiePath(mediaDir: string, kind: string, params: unknown): string | undefined {
  if (kind !== 'ai_image' && kind !== 'ai_video' && kind !== 'card_portrait') return undefined;
  try {
    const p = parseParams(kind, params).inputPath;
    return p === undefined ? undefined : resolveInside(inputsDir(mediaDir), p);
  } catch {
    return undefined;
  }
}

/** An AI wish as shown on the card: one paragraph, quotes and line breaks removed, cut at the last full sentence if over the limit. Empty = unusable. */
export function cardWishText(raw: string): string {
  const t = raw.replace(/[\s\u0000-\u001f]+/g, ' ').replace(/^["'«»“”„‘’\s]+|["'«»“”„‘’\s]+$/g, '').trim();
  if ([...t].length <= CARD_WISH_MAX) return t;
  const cut = [...t].slice(0, CARD_WISH_MAX).join('');
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('؟'), cut.lastIndexOf('?'));
  return end > 40 ? cut.slice(0, end + 1) : cut.trimEnd();
}

export type HandlerResult = { result: Record<string, unknown> };

export async function handle(job: { id: string; kind: JobKind; params: unknown }, deps: { ports: Ports; mediaDir: string; scanInput?: (jobId: string, relPath: string) => Promise<unknown> }): Promise<HandlerResult> {
  const { ports, mediaDir, scanInput } = deps;
  const started = performance.now();
  const ms = () => Math.round(performance.now() - started);
  await mkdir(join(mediaDir, OUT_SUBDIR), { recursive: true });

  switch (job.kind) {
    case 'poem': {
      const p = parseParams('poem', job.params);
      const { text } = await ports.llm.generate(p);
      if (!text.trim()) throw new Error('empty completion');
      return { result: { text, renderMs: ms() } };
    }
    case 'ai_image':
    case 'ai_video':
    case 'card_portrait': {
      const p = parseParams(job.kind, job.params);
      const inputPath = p.inputPath === undefined ? undefined : resolveInside(inputsDir(mediaDir), p.inputPath);
      if (inputPath) await stat(inputPath).catch(() => { throw new PermanentError('input file missing'); });
      if (inputPath && scanInput) await scanInput(job.id, p.inputPath!);   // size, real type, script markers, known-bad hashes
      const req = { prompt: p.prompt, ...(inputPath ? { inputPath } : {}) };
      const gen = job.kind !== 'ai_video' ? await ports.image.generate(req) : { ...(await ports.video.generate(req)), ext: 'mp4' as const };
      const o = outPaths(mediaDir, job.id, gen.ext);
      await writeFile(o.tmp, gen.bytes);
      await rename(o.tmp, o.final);
      return { result: { file: o.rel, bytes: gen.bytes.byteLength, renderMs: ms() } };
    }
    case 'card_wish': {
      const p = parseParams('card_wish', job.params);
      const { text } = await ports.llm.generate({ prompt: p.recipientKind, language: p.language, task: 'wish' });
      const wish = cardWishText(text);
      if (!wish) throw new Error('empty completion');
      return { result: { text: wish, renderMs: ms() } };
    }
    case 'card_image': {
      const p = parseParams('card_image', job.params);
      const o = outPaths(mediaDir, job.id, 'png');
      try {
        await ports.card.still({ ...p, outPath: o.tmp });
        await rename(o.tmp, o.final);
        return { result: { file: o.rel, bytes: (await stat(o.final)).size, renderMs: ms() } };
      } finally {
        await rm(o.tmp, { force: true });
      }
    }
    case 'card_preview': {
      const p = parseParams('card_preview', job.params);
      const o = outPaths(mediaDir, job.id, 'mp4');
      const tmp = `${o.tmp}.mp4`;   // the encoder insists on a video extension
      try {
        const { frames, fps } = await ports.card.preview({ ...p, outPath: tmp });
        await rename(tmp, o.final);
        return { result: { file: o.rel, bytes: (await stat(o.final)).size, frames, videoFps: fps, renderMs: ms() } };
      } finally {
        await rm(tmp, { force: true });
      }
    }
    case 'card_designs': {
      parseParams('card_designs', job.params);
      const o = outPaths(mediaDir, job.id, 'png');
      try {
        await ports.card.designs({ designs: CARD_DESIGNS.map((d) => ({ id: d.id, premium: d.premium })), stars: CARD_DESIGN_STARS, outPath: o.tmp });
        await rename(o.tmp, o.final);
        return { result: { file: o.rel, bytes: (await stat(o.final)).size, renderMs: ms() } };
      } finally {
        await rm(o.tmp, { force: true });
      }
    }
    case 'result_picture': {
      // idea 2+3: one PNG of the tree with its friends, the numbers read now (a burst shows the answers at render time)
      const p = parseParams('result_picture', job.params);
      if (!ports.picture || !ports.results) throw new Error('result picture port not configured');
      const snap = await ports.results.snapshot(p.treeId);
      if (!snap) throw new PermanentError('tree not found');
      const o = outPaths(mediaDir, job.id, 'png');
      try {
        await ports.picture.render({ ...snap, outPath: o.tmp });
        await rename(o.tmp, o.final);
        return { result: { file: o.rel, bytes: (await stat(o.final)).size, renderMs: ms() } };
      } finally {
        await rm(o.tmp, { force: true });
      }
    }
    case 'card_fonts': {
      const p = parseParams('card_fonts', job.params);
      const o = outPaths(mediaDir, job.id, 'png');
      try {
        await ports.card.fonts({ ...p, outPath: o.tmp });
        await rename(o.tmp, o.final);
        return { result: { file: o.rel, bytes: (await stat(o.final)).size, renderMs: ms() } };
      } finally {
        await rm(o.tmp, { force: true });
      }
    }
    case 'card_video': {
      const p = parseParams('card_video', job.params);
      const o = outPaths(mediaDir, job.id, 'mp4');
      const tmp = `${o.tmp}.mp4`;   // the encoder insists on a video extension
      try {
        const { frames, fps } = await ports.card.video({ ...p, outPath: tmp });
        await rename(tmp, o.final);
        return { result: { file: o.rel, bytes: (await stat(o.final)).size, frames, videoFps: fps, renderMs: ms() } };
      } finally {
        await rm(tmp, { force: true });
      }
    }
    case 'greeting_video': {
      const p = parseParams('greeting_video', job.params);
      const o = outPaths(mediaDir, job.id, 'mp4');
      const tmp = `${o.tmp}.mp4`;   // the encoder insists on a video extension
      try {
        const { frames, fps } = await ports.greeting.render({ ...p, outPath: tmp });
        await rename(tmp, o.final);
        const renderMs = ms();
        return { result: { file: o.rel, frames, renderMs, renderFps: Number(((frames * 1000) / renderMs).toFixed(2)), videoFps: fps } };
      } finally {
        await rm(tmp, { force: true });
      }
    }
  }
}
