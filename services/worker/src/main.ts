import postgres from 'postgres';
import { loadEnv, toConfig } from './config.js';
import { startHealth } from './health.js';
import { sweep } from './janitor.js';
import { anthropicLlm, geminiLlm, geminiVideo, openaiImage, openaiLlm } from './providers.js';
import { remotionCard, remotionGreeting, warmBundle } from './render.js';
import { createRunner } from './runner.js';
import { parseKeyRing } from '@archajon/shared';
import { DIGEST_WINDOW_MS, initErrorDigest, installFatalHandlers } from '@archajon/shared/error-digest';
import { alertOwner } from './alerts.js';
import { splitForIncident } from '@archajon/shared/incidents';
import { clamdEngine } from './clamd.js';
import { createOutboxSources, startOutboxLoop } from './outbox-consumer.js';
import { httpLedgerCredit, httpLedgerRefund } from './rewards.js';
import { createScheduler, pgMaintenance } from './scheduler.js';
import type { ImagePort, LlmPort, Ports, VideoPort } from './ports.js';
import { AI_KINDS, availability, reportAvailability } from './kind-availability.js';
import { remotionPicture } from './render.js';
import { resultSource } from './result-source.js';

const env = loadEnv(process.env);
const config = toConfig(env);
const log = (m: string) => console.log(`[worker ${new Date().toISOString()}] ${m}`);

const missing = (what: string) => ({ generate: async () => { throw new Error(`${what} not configured`); } });
const pickLlm = (): LlmPort => {
  switch (env.LLM_PROVIDER) {
    case 'gemini':
      return env.GEMINI_API_KEY ? geminiLlm(env.GEMINI_API_KEY) : missing('GEMINI_API_KEY');
    case 'anthropic':
      return env.ANTHROPIC_API_KEY ? anthropicLlm(env.ANTHROPIC_API_KEY) : missing('ANTHROPIC_API_KEY');
    default:
      return env.OPENAI_API_KEY ? openaiLlm(env.OPENAI_API_KEY) : missing('OPENAI_API_KEY');
  }
};
const llm: LlmPort = pickLlm();
const image: ImagePort = env.OPENAI_API_KEY ? openaiImage(env.OPENAI_API_KEY) : missing('OPENAI_API_KEY');
const video: VideoPort = env.GEMINI_API_KEY ? geminiVideo(env.GEMINI_API_KEY) : missing('GEMINI_API_KEY');
const ports: Ports = { llm, image, video, greeting: remotionGreeting({ browserExecutable: env.CHROME_EXECUTABLE, concurrency: 2 }), card: remotionCard({ browserExecutable: env.CHROME_EXECUTABLE, concurrency: 2 }) };

void warmBundle().then(() => log('video bundle ready'), (e) => log(`video bundle failed (built again on the first card): ${e instanceof Error ? e.name : 'unknown'}`));
const sql = postgres(config.databaseUrl, { max: config.concurrency + 2 });
// decision 94: tell the API which AI kinds this worker can serve (from its keys); a kind without its key is shown as "Tez kunda" and is not charged
const kinds = availability(env);
void reportAvailability(sql, kinds).then(() => log(`AI kinds served: ${AI_KINDS.filter((k) => kinds[k]).join(', ') || 'none'}`), (e) => log(`AI kinds report failed: ${e instanceof Error ? e.name : 'unknown'}`));
const engine = env.CLAMD_HOST ? clamdEngine({ host: env.CLAMD_HOST, port: env.CLAMD_PORT }) : undefined;
const ring = env.FIELD_KEYS ? parseKeyRing(env.FIELD_KEYS) : undefined;
// Decision 47: unexpected job failures reach the owner as one grouped summary per 15 minutes, as an info incident (one per window: the window is in the fingerprint).
if (env.OWNER_CHAT_ID) initErrorDigest('worker', { send: (text) => { const { title, detail } = splitForIncident(text); return alertOwner({ sql, ownerChatId: env.OWNER_CHAT_ID }, `digest:worker:${Math.floor(Date.now() / DIGEST_WINDOW_MS)}`, title, { severity: 'info', service: 'digest', detail }); }, log });
else log('OWNER_CHAT_ID is not set: the worker error summary to the owner is OFF');
installFatalHandlers('worker');
const runner = createRunner({ sql, ports, config: { ...config, ...(engine ? { engine } : {}) }, log });
const health = await startHealth(config.port, async () => {
  await sql`select 1`;
  return { inflight: runner.inflight, workerId: config.workerId };
});

const janitor = () => sweep(config.mediaDir, config.inputMaxAgeMs).then((r) => r.length && log(`janitor removed ${r.length} stale file(s)`), (e) => log(`janitor failed: ${e}`));
void janitor();
const janitorTimer = setInterval(janitor, 3600_000);

runner.start();
const maintenance = pgMaintenance(config.maintenanceUrls, sql, (url) => postgres(url, { max: 1 }));
// idea 2+3: the owner's result picture (job kind result_picture): the PNG renderer and the numbers it draws, read through the core role
ports.picture = remotionPicture({ browserExecutable: env.CHROME_EXECUTABLE });
ports.results = resultSource(maintenance);
const scheduler = createScheduler({ sql, port: maintenance, workerId: config.workerId, log, mediaDir: config.mediaDir, ring, botToken: env.BOT_TOKEN, ownerChatId: env.OWNER_CHAT_ID, credit: env.INTERNAL_HMAC_KEY ? httpLedgerCredit(env.LEDGER_URL, env.INTERNAL_HMAC_KEY) : undefined, engine });
scheduler.start();
// events that need a reaction in another schema: account deletion cascade, guess/job notifications, paid gifts
const outboxSources = createOutboxSources(config.maintenanceUrls, sql, (url) => postgres(url, { max: 1 }));
const outbox = startOutboxLoop({ port: maintenance, log, deps: { refund: env.INTERNAL_HMAC_KEY ? httpLedgerRefund(env.LEDGER_URL, env.INTERNAL_HMAC_KEY) : undefined, alert: { sql, ownerChatId: env.OWNER_CHAT_ID } }, sources: outboxSources.sources });
log(`started, concurrency ${config.concurrency}, health on 127.0.0.1:${config.port}`);

let closing = false;
async function shutdown(sig: string) {
  if (closing) return;
  closing = true;
  log(`${sig}: draining ${runner.inflight} job(s)`);
  clearInterval(janitorTimer);
  scheduler.stop();
  outbox.stop();
  await runner.stop();
  await maintenance.close();
  await outboxSources.close();
  health.close();
  await sql.end({ timeout: 5 });
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
