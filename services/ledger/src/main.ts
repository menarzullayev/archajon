import { serve } from '@hono/node-server';
import postgres from 'postgres';
import { initErrorDigest, installFatalHandlers } from '@archajon/shared/error-digest';
import { createApp } from './app.js';
import { loadEnv } from './config.js';
import { telegramOwnerAlert } from './owner-alert.js';
import { httpTelegram } from './telegram.js';

const env = loadEnv(process.env);
const sql = postgres(env.DATABASE_URL_LEDGER, { max: 10 });
const app = createApp({ sql, hmacKey: env.INTERNAL_HMAC_KEY, telegram: httpTelegram(env.BOT_TOKEN) });
// Decision 47: unexpected errors reach the owner as one grouped summary per 15 minutes. Without OWNER_CHAT_ID there is nowhere to send it: say so, do not pretend.
if (env.OWNER_CHAT_ID) initErrorDigest('ledger', { send: telegramOwnerAlert(env.BOT_TOKEN, env.OWNER_CHAT_ID) });
else console.error('OWNER_CHAT_ID is not set: the ledger error summary to the owner is OFF');
installFatalHandlers('ledger');
serve({ fetch: app.fetch, port: env.PORT_LEDGER, hostname: '127.0.0.1' });
console.log(`ledger listening on 127.0.0.1:${env.PORT_LEDGER}`);
