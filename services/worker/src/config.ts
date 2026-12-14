import { hostname } from 'node:os';
import { resolve } from 'node:path';
import { z } from 'zod';

const Env = z.object({
  DATABASE_URL_JOBS: z.string().min(1),
  MEDIA_DIR: z.string().min(1),
  PORT_WORKER: z.coerce.number().int().min(1).max(65535).default(8033),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
  WORKER_LOCK_SECONDS: z.coerce.number().int().min(30).default(600),
  WORKER_POLL_MS: z.coerce.number().int().min(50).default(1000),
  WORKER_BACKOFF_BASE_SECONDS: z.coerce.number().int().min(1).default(30),
  LLM_PROVIDER: z.enum(['openai', 'gemini']).default('openai'),
  OPENAI_API_KEY: z.string().min(1).optional(),
  GEMINI_API_KEY: z.string().min(1).optional(),
  CHROME_EXECUTABLE: z.string().min(1).optional(),
});

export type WorkerConfig = {
  databaseUrl: string;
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
