import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { connect } from './db.ts';
import { HttpLedgerClient } from './ledger-client.ts';

const config = loadConfig();
const sql = connect(config.DATABASE_URL_CORE);
const app = createApp({ sql, config, ledger: new HttpLedgerClient(config.LEDGER_URL, config.INTERNAL_HMAC_KEY), now: Date.now });

const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: config.PORT_API });
console.log(`api listening on 127.0.0.1:${config.PORT_API}`);

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    server.close();
    void sql.end({ timeout: 5 }).then(() => process.exit(0));
  });
}
