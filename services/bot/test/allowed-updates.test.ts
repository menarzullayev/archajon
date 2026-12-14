import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALLOWED_UPDATES, registerWebhook } from '../src/webhook.js';
import { PATH_SECRET, WEBHOOK_SECRET } from './helpers.js';

const SRC = join(import.meta.dirname, '../src');

/** Update types a source file listens for: bot.on('<type>[:filter]'), plus `message` for every bot.command(...) / simple(...) command. */
export function handledUpdateTypes(source: string): Set<string> {
  const types = new Set<string>();
  for (const m of source.matchAll(/\bbot\.on\(\s*(\[[^\]]*\]|'[^']*')/g)) {
    for (const q of m[1]!.matchAll(/'([^']+)'/g)) types.add(q[1]!.split(':')[0]!);
  }
  if (/\bbot\.command\(|\bsimple\(/.test(source)) types.add('message');
  return types;
}

describe('allowed_updates', () => {
  const handled = handledUpdateTypes(readFileSync(join(SRC, 'bot.ts'), 'utf8'));

  it('every update type a handler listens for is in ALLOWED_UPDATES', () => {
    expect(handled.size).toBeGreaterThanOrEqual(5);   // the scanner must really see the handlers
    for (const type of handled) expect(ALLOWED_UPDATES as readonly string[], `a handler listens for "${type}"`).toContain(type);
  });
  it('ALLOWED_UPDATES asks for nothing the bot does not handle', () => {
    for (const type of ALLOWED_UPDATES) expect([...handled], type).toContain(type);
  });
  it('chat_member is requested from Telegram (it is not delivered by default)', () => {
    expect(ALLOWED_UPDATES).toContain('chat_member');
  });
  it('the scanner itself detects a handler on a type missing from the list', () => {
    const types = handledUpdateTypes("bot.on('message:text', a); bot.on(['edited_message', 'my_chat_member'], b); bot.on('poll_answer', c);");
    expect([...types].sort()).toEqual(['edited_message', 'message', 'my_chat_member', 'poll_answer']);
    expect(['poll_answer', 'edited_message'].filter((x) => !(ALLOWED_UPDATES as readonly string[]).includes(x))).toHaveLength(2);
  });
  it('setWebhook is called with the single allowed_updates list, the secret token and the secret-path URL', async () => {
    const calls: unknown[][] = [];
    await registerWebhook({ setWebhook: async (...a: unknown[]) => { calls.push(a); return true; } } as never, { baseUrl: 'https://example.test', pathSecret: PATH_SECRET, secret: WEBHOOK_SECRET });
    expect(calls).toEqual([[`https://example.test/tg/${PATH_SECRET}`, { allowed_updates: [...ALLOWED_UPDATES], secret_token: WEBHOOK_SECRET }]]);
  });
  it('the allowed_updates list lives in one place: no other source file spells out update types for Telegram', () => {
    for (const f of ['bot.ts', 'app.ts', 'http-ports.ts', 'main.ts']) expect(readFileSync(join(SRC, f), 'utf8'), f).not.toMatch(/allowed_updates/);
  });
});
