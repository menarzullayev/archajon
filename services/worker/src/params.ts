import { isAbsolute, relative, resolve, sep } from 'node:path';
import { realpathSync } from 'node:fs';
import { z } from 'zod';
import { CARD_DESIGN_IDS, CARD_KINDS, CARD_SIGN_LINE, CARD_STYLES, CARD_WISH_MAX, LANGS } from '@archajon/shared';

/** Thrown for errors a retry cannot fix (bad params, path escape). The runner fails the job at once. */
export class PermanentError extends Error {}

const Language = z.enum(LANGS);

/** Letters/marks/digits, space, apostrophes, hyphen. No dots, slashes, colons, control characters. */
const Name = z.string().trim().min(1).max(32).regex(/^[\p{L}][\p{L}\p{M}\p{N} '’ʻ‘`-]*$/u, 'unsafe characters');

const Prompt = z.string().trim().min(1).max(500).refine((s) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s), 'control characters');

/** A selfie path as stored by whoever enqueued the job; confinement is checked separately by resolveInside. */
const InputPath = z.string().min(1).max(260).refine((s) => !s.includes('\0'), 'NUL in path');

/** ARCHA.61: the look of a chat card. The wish may hold any text (it is drawn, never run), but no control characters. */
const CardWish = z.string().trim().min(1).max(CARD_WISH_MAX).refine((s) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s), 'control characters');
const CardLook = { name: Name, recipientKind: z.enum(CARD_KINDS), language: Language, design: z.enum(CARD_DESIGN_IDS), style: z.enum(CARD_STYLES), wish: CardWish, mark: z.boolean(), signature: z.string().regex(CARD_SIGN_LINE).nullable().optional() };

export const ParamSchemas = {
  poem: z.strictObject({ prompt: Prompt, language: Language }),
  ai_image: z.strictObject({ prompt: Prompt, inputPath: InputPath.optional() }),
  ai_video: z.strictObject({ prompt: Prompt, inputPath: InputPath.optional() }),
  greeting_video: z.strictObject({
    name: Name,
    recipientKind: z.enum(['friend', 'family', 'colleague', 'teacher']),
    language: Language,
  }),
  card_image: z.strictObject(CardLook),
  card_video: z.strictObject(CardLook),
  card_wish: z.strictObject({ recipientKind: z.enum(CARD_KINDS), language: Language }),
  card_preview: z.strictObject(CardLook),
  /** ARCHA.64 K7: the AI portrait: the same params and the same provider as ai_image, a kind of its own so that the chat bot (not a push) tells the person */
  card_portrait: z.strictObject({ prompt: Prompt, inputPath: InputPath }),
  card_fonts: z.strictObject({ name: Name, design: z.enum(CARD_DESIGN_IDS), language: Language }),
  /** decision 82: the 12-design preview sheet; no params (the designs and their prices are the constants of the shared package) */
  card_designs: z.strictObject({}),
  /** idea 2+3: the owner's picture of one tree (the worker reads its numbers; no names in the job) */
  result_picture: z.strictObject({ treeId: z.string().uuid() }),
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
