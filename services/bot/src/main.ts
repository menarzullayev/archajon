import { serve } from '@hono/node-server';
import { Bot } from 'grammy';
import postgres from 'postgres';
import { createApp } from './app.js';
import { createBot } from './bot.js';
import { parseKeyRing } from '@archajon/shared';
import { loadEnv } from './config.js';
import { grammyTelegram, httpApi, httpLedger } from './http-ports.js';
import { createNotifier, pgNotifications } from './notifier.js';
import { pgSupport } from './support.js';
import { registerWebhook } from './webhook.js';

const env = loadEnv(process.env);
const sql = postgres(env.DATABASE_URL_BOT, { max: 5, onnotice: () => {} });
// A bare Bot only provides bot.api for the Telegram port; createBot() builds the one that handles updates.
const botApi = new Bot(env.BOT_TOKEN).api;
const tg = grammyTelegram(botApi, { customEmoji: env.CUSTOM_EMOJI === '1' });
const bot = createBot({
  token: env.BOT_TOKEN, username: env.BOT_USERNAME, baseUrl: env.PUBLIC_BASE_URL, tg,
  ledger: httpLedger(env.LEDGER_URL, env.INTERNAL_HMAC_KEY), api: httpApi(env.API_URL, env.INTERNAL_HMAC_KEY),
  ...(env.FIELD_KEYS ? { support: pgSupport(sql, parseKeyRing(env.FIELD_KEYS)) } : {}),
});
const app = createApp({ sql, bot, tg, hmacKey: env.INTERNAL_HMAC_KEY, webhookSecret: env.WEBHOOK_SECRET, webhookPathSecret: env.WEBHOOK_PATH_SECRET });
const notifier = createNotifier({ store: pgNotifications(sql), tg, baseUrl: env.PUBLIC_BASE_URL, log: (m) => console.log(`[notifier] ${m}`) });
notifier.start();
if (env.SET_WEBHOOK_ON_START === '1') {
  // class name only: errors from fetch/grammY can embed the token URL
  registerWebhook(botApi, { baseUrl: env.PUBLIC_BASE_URL, pathSecret: env.WEBHOOK_PATH_SECRET, secret: env.WEBHOOK_SECRET })
    .then(() => console.log('webhook registered'), (e) => console.error('webhook registration failed:', e instanceof Error ? e.name : 'unknown'));
}
serve({ fetch: app.fetch, hostname: '127.0.0.1', port: env.PORT_BOT }, (i) => console.log(`bot listening on 127.0.0.1:${i.port}`));
