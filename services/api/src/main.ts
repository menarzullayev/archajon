import { serve } from '@hono/node-server';
import { httpBotAdmin, httpBotLanguage, httpBotVideo, httpLedgerAdmin } from './admin/ports.ts';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { connect } from './db.ts';
import { parseKeyRing } from '@archajon/shared';
import { DIGEST_WINDOW_MS, initErrorDigest, installFatalHandlers } from '@archajon/shared/error-digest';
import { alertOwners } from './admin/alerts.ts';
import { HttpLedgerClient } from './ledger-client.ts';
import { telegramOidcPort } from './oidc.ts';
import { telegramAvatarPort } from './avatars.ts';
import { telegramDocumentPort } from './documents.ts';
import { pgSecrets } from './secrets.ts';

const config = loadConfig();
const sql = connect(config.DATABASE_URL_CORE);
const secrets = config.FIELD_KEYS && config.ANON_PEPPER ? pgSecrets(sql, parseKeyRing(config.FIELD_KEYS), config.ANON_PEPPER) : undefined;
const app = createApp({ sql, config, ledger: new HttpLedgerClient(config.LEDGER_URL, config.INTERNAL_HMAC_KEY), now: Date.now, ...(secrets ? { secrets } : {}),
  ...(config.TG_OIDC_CLIENT_ID && config.TG_OIDC_CLIENT_SECRET ? { oidc: telegramOidcPort({ clientId: config.TG_OIDC_CLIENT_ID, clientSecret: config.TG_OIDC_CLIENT_SECRET }) } : {}),
  admin: { ledger: httpLedgerAdmin(config.LEDGER_URL, config.INTERNAL_HMAC_KEY), bot: httpBotAdmin(config.BOT_URL, config.INTERNAL_HMAC_KEY) },
  botLanguage: httpBotLanguage(config.BOT_URL, config.INTERNAL_HMAC_KEY),
  botVideo: httpBotVideo(config.BOT_URL, config.INTERNAL_HMAC_KEY),
  avatars: telegramAvatarPort(config.BOT_TOKEN), documents: telegramDocumentPort(config.BOT_TOKEN) });

// Decision 47: unexpected errors reach the owner as one grouped summary per 15 minutes, as an info incident (ops.incident_report), which the bot dispatcher sends.
// The dedupe key is the 15-minute slot, so a crash loop cannot queue more than one summary per slot even though every restart starts with an empty window.
initErrorDigest('api', { send: (text) => alertOwners(sql, 'error_digest', { text }, `error_digest:api:${Math.floor(Date.now() / DIGEST_WINDOW_MS)}`) });
installFatalHandlers('api');

const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: config.PORT_API });
console.log(`api listening on 127.0.0.1:${config.PORT_API}`);

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    server.close();
    void sql.end({ timeout: 5 }).then(() => process.exit(0));
  });
}
