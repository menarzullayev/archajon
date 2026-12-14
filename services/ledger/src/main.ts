import { serve } from '@hono/node-server';
import postgres from 'postgres';
import { createApp } from './app.js';
import { loadEnv } from './config.js';
import { httpTelegram } from './telegram.js';

const env = loadEnv(process.env);
const sql = postgres(env.DATABASE_URL_LEDGER, { max: 10 });
const app = createApp({ sql, hmacKey: env.INTERNAL_HMAC_KEY, telegram: httpTelegram(env.BOT_TOKEN) });
serve({ fetch: app.fetch, port: env.PORT_LEDGER, hostname: '127.0.0.1' });
console.log(`ledger listening on 127.0.0.1:${env.PORT_LEDGER}`);
