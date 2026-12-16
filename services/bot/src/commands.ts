import type { Context, NextFunction } from 'grammy';
import { COMMAND_ALIASES } from '@archajon/shared';

type Entity = { type: string; offset: number; length: number };
type Msg = { text?: string; entities?: Entity[] };

/**
 * ARCHA.65: a localized command (/yolka, /tree, /agac@archajon_game ...) becomes its canonical name (/archa) in place,
 * so the existing handlers serve every language. Only a bot_command entity at offset 0 is touched; the other entities
 * shift by the length change. Returns false when nothing changed.
 */
export function rewriteAlias(msg: Msg | undefined): boolean {
  const text = msg?.text;
  const ent = msg?.entities?.find((e) => e.type === 'bot_command' && e.offset === 0);
  if (!text || !ent || !msg?.entities) return false;
  const raw = text.slice(1, ent.length);                 // "yolka" or "yolka@archajon_game"
  const at = raw.indexOf('@');
  const name = (at === -1 ? raw : raw.slice(0, at)).toLowerCase();
  const canonical = COMMAND_ALIASES.get(name);
  if (!canonical || canonical === name) return false;
  const replaced = `/${canonical}${at === -1 ? '' : raw.slice(at)}`;
  const delta = replaced.length - ent.length;
  msg.text = replaced + text.slice(ent.length);
  msg.entities = msg.entities.map((e) => (e === ent ? { ...e, length: replaced.length } : e.offset >= ent.length ? { ...e, offset: e.offset + delta } : e));
  return true;
}

export async function aliasCommands(ctx: Context, next: NextFunction): Promise<void> {
  rewriteAlias(ctx.message as Msg | undefined);
  await next();
}
