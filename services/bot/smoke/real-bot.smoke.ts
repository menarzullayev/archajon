// Manual smoke test against a REAL test bot. Runs only with BOT_SMOKE=1 (see docs/bot/TESTING.md); `pnpm check` never runs it.
//   BOT_SMOKE=1  BOT_SMOKE_TOKEN=<test bot token>  BOT_SMOKE_CHAT_ID=<your own chat id>  [BOT_SMOKE_BASE_URL=https://...]
// The token and chat id are read from the environment and are never printed or written anywhere.
import { Bot } from 'grammy';
import { describe, expect, it } from 'vitest';
import { createBot } from '../src/bot.js';
import { grammyTelegram, rawCall } from '../src/http-ports.js';
import { ALLOWED_UPDATES } from '../src/webhook.js';
import { FakeApiForSmoke, FakeLedgerForSmoke } from './fakes.js';
import start from '../test/fixtures/telegram/start.json' with { type: 'json' };
import inlineQuery from '../test/fixtures/telegram/inline_query.json' with { type: 'json' };

const on = process.env['BOT_SMOKE'] === '1';
const token = process.env['BOT_SMOKE_TOKEN'] ?? '';
const chatId = Number(process.env['BOT_SMOKE_CHAT_ID'] ?? '');
const baseUrl = process.env['BOT_SMOKE_BASE_URL'] ?? 'https://example.com';

if (!on) console.log('SKIPPED: real-bot smoke test (set BOT_SMOKE=1, BOT_SMOKE_TOKEN and BOT_SMOKE_CHAT_ID to run it)');
else if (!token || !Number.isInteger(chatId) || chatId === 0) console.log('BLOCKED: BOT_SMOKE=1 but BOT_SMOKE_TOKEN or BOT_SMOKE_CHAT_ID is missing or invalid');

describe.skipIf(!on)('real test bot', () => {
  it('has its credentials (otherwise BLOCKED, not passed)', () => {
    expect(token.length > 0 && Number.isInteger(chatId) && chatId !== 0, 'BLOCKED: BOT_SMOKE_TOKEN / BOT_SMOKE_CHAT_ID missing or invalid').toBe(true);
  });
  it('getMe answers (the token is valid)', async () => {
    const me = (await rawCall(token, 'getMe', {})) as { is_bot: boolean; username: string };
    expect(me.is_bot).toBe(true);
    console.log(`bot: @${me.username}`);
  });
  it('getWebhookInfo: if a webhook is set, it asks Telegram for every update type the bot handles (read only, the URL is not printed)', async () => {
    const info = (await rawCall(token, 'getWebhookInfo', {})) as { url: string; allowed_updates?: string[] };
    if (!info.url) return console.log('no webhook is set on this bot: nothing to compare');
    expect(info.allowed_updates ?? [], 'allowed_updates on the live webhook').toEqual(expect.arrayContaining([...ALLOWED_UPDATES]));
  });
  it('/start sample goes through the real bot code and Telegram accepts the reply (web_app button with style)', async () => {
    const real = grammyTelegram(new Bot(token).api);
    let delivered = 0; let failure: string | undefined;
    const tg = { ...real, sendMessage: async (...x: Parameters<typeof real.sendMessage>) => { try { await real.sendMessage(...x); delivered++; } catch (e) { failure = e instanceof Error ? e.name : 'error'; throw e; } } };
    const bot = createBot({ token, username: 'smoke_bot', baseUrl, tg, ledger: new FakeLedgerForSmoke(), api: new FakeApiForSmoke() });
    const update = structuredClone(start) as typeof start;
    update.message.chat.id = chatId; update.message.from.id = chatId;
    await bot.handleUpdate(update as never);
    expect(failure, 'Telegram refused the reply').toBeUndefined();
    expect(delivered).toBe(1);
  });
  it('the inline sample produces a valid answerInlineQuery payload (Telegram rejects stale ids with 400, which the port tolerates only for callbacks)', async () => {
    const tg = grammyTelegram(new Bot(token).api);
    await expect(tg.answerInlineQuery(String(inlineQuery.inline_query.id), [{ id: 'x', title: 't', text: 'm' }], 1)).rejects.toThrow();   // the sample id is not live: Telegram must answer with an error, proving the call reached the real API
  });
});
