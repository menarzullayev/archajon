import { hostname } from 'node:os';
import { resolve } from 'node:path';
import { z } from 'zod';

const Env = z.object({
  DATABASE_URL_JOBS: z.string().min(1),
  // optional: each lets the scheduler run that schema's own maintenance functions with that schema's role (nothing else)
  DATABASE_URL_CORE: z.string().min(1).optional(),
  DATABASE_URL_ANALYTICS: z.string().min(1).optional(),
  DATABASE_URL_LEDGER: z.string().min(1).optional(),
  DATABASE_URL_BOT: z.string().min(1).optional(),
  MEDIA_DIR: z.string().min(1),
  /** letter-media scanning downloads files through the Bot API; without it that schedule fails with a clear message */
  BOT_TOKEN: z.string().min(10).optional(),
  /** the ledger service, to pay achievement and marathon prizes (the worker never writes points itself) */
  LEDGER_URL: z.string().url().default('http://127.0.0.1:8031'),
  INTERNAL_HMAC_KEY: z.string().min(32).optional(),
  /** where money alerts go (a Telegram user id of the owner); without it the reconciliation and fraud schedules fail loudly instead of staying silent */
  OWNER_CHAT_ID: z.coerce.number().int().positive().optional(),
  /** key ring (packages/shared crypto.ts): needed to put decrypted support messages into a user's export */
  FIELD_KEYS: z.string().min(1).optional(),
  /** clamd (INSTREAM over TCP). Without it uploads are checked by type/size/markers only */
  CLAMD_HOST: z.string().min(1).optional(),
  CLAMD_PORT: z.coerce.number().int().min(1).max(65535).default(3310),
  PORT_WORKER: z.coerce.number().int().min(1).max(65535).default(8033),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
  WORKER_LOCK_SECONDS: z.coerce.number().int().min(30).default(600),
  WORKER_POLL_MS: z.coerce.number().int().min(50).default(1000),
  WORKER_BACKOFF_BASE_SECONDS: z.coerce.number().int().min(1).default(30),
  LLM_PROVIDER: z.enum(['openai', 'gemini', 'anthropic']).default('openai'),
  OPENAI_API_KEY: z.string().min(1).optional(),
  GEMINI_API_KEY: z.string().min(1).optional(),
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  CHROME_EXECUTABLE: z.string().min(1).optional(),
});

export type WorkerConfig = {
  databaseUrl: string;
  /** antivirus engine (clamd) for uploads; absent = type/size/marker checks only */
  engine?: import('./scan.js').ScanOptions['engine'];
  maintenanceUrls: Partial<Record<'core' | 'analytics' | 'ledger' | 'bot', string>>;
  mediaDir: string;
  port: number;
  concurrency: number;
  lockSeconds: number;
  pollMs: number;
  backoffBaseSeconds: number;
  workerId: string;
  /** Maximum age of a selfie input before the janitor removes it. */
  inputMaxAgeMs: number;
};

export function loadEnv(env: NodeJS.ProcessEnv) {
  const r = Env.safeParse(env);
  // Report only variable names, never values.
  if (!r.success) throw new Error(`invalid env: ${r.error.issues.map((i) => i.path.join('.')).join(', ')}`);
  return r.data;
}

export function toConfig(e: ReturnType<typeof loadEnv>): WorkerConfig {
  return {
    databaseUrl: e.DATABASE_URL_JOBS,
    maintenanceUrls: {
      ...(e.DATABASE_URL_CORE && { core: e.DATABASE_URL_CORE }), ...(e.DATABASE_URL_ANALYTICS && { analytics: e.DATABASE_URL_ANALYTICS }),
      ...(e.DATABASE_URL_LEDGER && { ledger: e.DATABASE_URL_LEDGER }), ...(e.DATABASE_URL_BOT && { bot: e.DATABASE_URL_BOT }),
    },
    mediaDir: resolve(e.MEDIA_DIR),
    port: e.PORT_WORKER,
    concurrency: e.WORKER_CONCURRENCY,
    lockSeconds: e.WORKER_LOCK_SECONDS,
    pollMs: e.WORKER_POLL_MS,
    backoffBaseSeconds: e.WORKER_BACKOFF_BASE_SECONDS,
    workerId: `${hostname()}:${process.pid}:${Math.random().toString(36).slice(2, 8)}`,
    inputMaxAgeMs: 24 * 3600 * 1000,
  };
}
