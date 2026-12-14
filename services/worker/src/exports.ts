import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { decryptField, type KeyRing } from '@archajon/shared';
import type { MaintenancePort } from './scheduler.js';
import { resolveInside } from './params.js';

export const EXPORT_SUBDIR = 'exports';
export const exportsDir = (mediaDir: string) => join(mediaDir, EXPORT_SUBDIR);
const MAX_PER_TICK = 5;

interface Ctx { port: MaintenancePort; mediaDir: string; ring?: KeyRing | undefined; log: (m: string) => void; now?: () => Date }

const one = async (port: MaintenancePort, schema: 'core' | 'ledger' | 'bot' | 'jobs', fn: string, userId: number): Promise<unknown> =>
  (await port.query(schema, `select ${fn}($1) as d`, [userId]))[0]?.['d'];

/** Support messages are stored encrypted; the user's export carries them readable (the key never leaves this process). */
function decryptTickets(bot: unknown, ring: KeyRing | undefined): unknown {
  const b = bot as { tickets?: { id: number; messages?: { body: string | null; body_enc: string | null; key_id: number | null }[] }[] } | null;
  for (const t of b?.tickets ?? []) {
    for (const m of t.messages ?? []) {
      if (m.body_enc && m.key_id) {
        if (!ring) throw new Error('FIELD_KEYS is not configured: cannot decrypt support messages');
        m.body = decryptField(ring, Buffer.from(m.body_enc, 'base64'), m.key_id, `bot.support_messages:${t.id}`);
      }
      delete (m as { body_enc?: unknown }).body_enc;
      delete (m as { key_id?: unknown }).key_id;
    }
  }
  return bot;
}

/** Builds every requested export (up to 5 per tick): one JSON file per user under MEDIA_DIR/exports, readable only by the service user. */
export async function buildExports(c: Ctx): Promise<number> {
  let built = 0;
  for (let i = 0; i < MAX_PER_TICK; i++) {
    const [claimed] = await c.port.query('core', 'select id, user_id from core.claim_export()');
    if (!claimed) break;
    const id = String(claimed['id']); const userId = Number(claimed['user_id']);
    const rel = `${EXPORT_SUBDIR}/${id}.json`;
    try {
      const doc = {
        exportedAt: (c.now?.() ?? new Date()).toISOString(), userId,
        core: await one(c.port, 'core', 'core.export_user_data', userId),
        ledger: await one(c.port, 'ledger', 'ledger.export_user_data', userId),
        bot: decryptTickets(await one(c.port, 'bot', 'bot.export_user_data', userId), c.ring),
        jobs: await one(c.port, 'jobs', 'jobs.export_user_data', userId),
      };
      const text = JSON.stringify(doc, null, 1);
      const abs = resolveInside(exportsDir(c.mediaDir), `${id}.json`);
      await mkdir(dirname(abs), { recursive: true });
      const tmp = `${abs}.${process.pid}.tmp`;
      await writeFile(tmp, text, { mode: 0o600 });
      await rename(tmp, abs);
      await c.port.query('core', 'select core.finish_export($1, $2, $3)', [id, rel, Buffer.byteLength(text)]);
      built++;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await c.port.query('core', 'select core.fail_export($1, $2)', [id, msg]);
      c.log(`export ${id} failed: ${msg}`);
    }
  }
  return built;
}

/** Marks exports older than 7 days as expired and deletes their files. */
export async function expireExports(c: Ctx): Promise<number> {
  const rows = await c.port.query('core', 'select asset_path from core.expire_exports()');
  for (const r of rows) {
    const rel = String(r['asset_path']);
    if (!/^exports\/[0-9a-f-]{36}\.json$/.test(rel)) { c.log(`export file name not recognised, left alone: ${rel.slice(0, 60)}`); continue; }
    await rm(resolveInside(exportsDir(c.mediaDir), rel.slice(EXPORT_SUBDIR.length + 1)), { force: true });
  }
  return rows.length;
}
