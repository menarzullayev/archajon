import { z } from 'zod';

const Env = z.object({
  DATABASE_URL_LEDGER: z.string().min(1),
  INTERNAL_HMAC_KEY: z.string().min(32, 'INTERNAL_HMAC_KEY must be at least 32 chars'),
  BOT_TOKEN: z.string().min(1),
  PORT_LEDGER: z.coerce.number().int().min(1).max(65535).default(8031),
});

export function loadEnv(env: NodeJS.ProcessEnv) {
  const r = Env.safeParse(env);
  // Report only variable names, never values.
  if (!r.success) throw new Error(`invalid env: ${r.error.issues.map((i) => i.path.join('.')).join(', ')}`);
  return r.data;
}
