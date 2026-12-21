import { serve } from '@hono/node-server';
import postgres from 'postgres';
import { DIGEST_WINDOW_MS, initErrorDigest, installFatalHandlers } from '@archajon/shared/error-digest';
import { reportIncident, splitForIncident, type IncidentSql } from '@archajon/shared/incidents';
import { createApp } from './app.js';
import { loadEnv } from './config.js';
import { httpTelegram } from './telegram.js';

const env = loadEnv(process.env);
const sql = postgres(env.DATABASE_URL_LEDGER, { max: 10 });
const app = createApp({ sql, hmacKey: env.INTERNAL_HMAC_KEY, telegram: httpTelegram(env.BOT_TOKEN) });
// Decision 47: unexpected errors reach the owner as one grouped summary per 15 minutes. Without OWNER_CHAT_ID there is nowhere to send it: say so, do not pretend.
if (env.OWNER_CHAT_ID) initErrorDigest('ledger', { send: (text) => { const { title, detail } = splitForIncident(text); return reportIncident(sql as unknown as IncidentSql, { fingerprint: `digest:ledger:${Math.floor(Date.now() / DIGEST_WINDOW_MS)}`, severity: 'info', service: 'digest', title, detail }); } });
else console.error('OWNER_CHAT_ID is not set: the ledger error summary to the owner is OFF');
installFatalHandlers('ledger');
// decision 92 A: unclaimed gift links give their points back to the sender (the sweeper, every 5 minutes; each link once)
const sweepGifts = () => sql<{ n: number }[]>`select ledger.expire_gift_links(100) as n`.then((r) => { if (r[0]?.n) console.log(`gift links expired: ${r[0].n}`); }, (e) => console.error('gift sweep failed', e instanceof Error ? e.name : 'unknown'));
void sweepGifts();
setInterval(sweepGifts, 300_000).unref();
serve({ fetch: app.fetch, port: env.PORT_LEDGER, hostname: '127.0.0.1' });
console.log(`ledger listening on 127.0.0.1:${env.PORT_LEDGER}`);
