import { isAbsolute, relative, resolve, sep } from 'node:path';
import { realpathSync } from 'node:fs';
import { z } from 'zod';
import { LANGS } from '@archajon/shared';

/** Thrown for errors a retry cannot fix (bad params, path escape). The runner fails the job at once. */
export class PermanentError extends Error {}

const Language = z.enum(LANGS);

/** Letters/marks/digits, space, apostrophes, hyphen. No dots, slashes, colons, control characters. */
const Name = z.string().trim().min(1).max(32).regex(/^[\p{L}][\p{L}\p{M}\p{N} '’ʻ‘`-]*$/u, 'unsafe characters');

const Prompt = z.string().trim().min(1).max(500).refine((s) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s), 'control characters');

/** A selfie path as stored by whoever enqueued the job; confinement is checked separately by resolveInside. */
const InputPath = z.string().min(1).max(260).refine((s) => !s.includes('\0'), 'NUL in path');

export const ParamSchemas = {
  poem: z.strictObject({ prompt: Prompt, language: Language }),
  ai_image: z.strictObject({ prompt: Prompt, inputPath: InputPath.optional() }),
  ai_video: z.strictObject({ prompt: Prompt, inputPath: InputPath.optional() }),
  greeting_video: z.strictObject({
    name: Name,
    recipientKind: z.enum(['friend', 'family', 'colleague', 'teacher']),
    language: Language,
  }),
} as const;

export type JobKind = keyof typeof ParamSchemas;
export type JobParams<K extends JobKind> = z.infer<(typeof ParamSchemas)[K]>;

export function parseParams<K extends JobKind>(kind: K, raw: unknown): JobParams<K> {
  const r = ParamSchemas[kind].safeParse(raw);
  if (!r.success) throw new PermanentError(`invalid params: ${r.error.issues.map((i) => i.path.join('.') || '(root)').join(', ')}`);
  return r.data as JobParams<K>;
}

/** Resolve `p` (relative to base, or absolute) and refuse anything outside `base`, including via symlinks. */
export function resolveInside(base: string, p: string): string {
  const root = resolve(base);
  const full = resolve(root, p);
  const rel = relative(root, full);
  if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw new PermanentError('path escapes allowed directory');
  try {
    const real = relative(realpathSync(root), realpathSync(full));
    if (real === '..' || real.startsWith(`..${sep}`) || isAbsolute(real)) throw new PermanentError('path escapes allowed directory');
  } catch (e) {
    if (e instanceof PermanentError) throw e;
    // File does not exist (yet): the lexical check above is all we can do.
  }
  return full;
}
