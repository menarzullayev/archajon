import { readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { HandlerCtx } from './scheduler.js';
import { resolveInside } from './params.js';
import { INPUT_SUBDIR } from './handlers.js';
import { SELFIE_REF } from '@archajon/shared';

/** A selfie the card bot stored but no job ever used (or whose job row is gone). A used one is removed 23 h after its job started, so 48 h after the upload nothing legitimate is left. */
export const STALE_SELFIE_HOURS = 48;
export async function sweepStaleSelfies(mediaDir: string, nowMs = Date.now()): Promise<number> {
  const dir = join(mediaDir, INPUT_SUBDIR);
  let n = 0;
  for (const name of await readdir(dir).catch(() => [] as string[])) {
    if (!SELFIE_REF.test(name)) continue;   // only the card selfies (sf-<user>-<uuid>.jpg|png); the files of other features are never touched here
    const info = await stat(join(dir, name)).catch(() => null);
    if (info?.isFile() && nowMs - info.mtimeMs > STALE_SELFIE_HOURS * 3_600_000) { await rm(join(dir, name), { force: true }); n++; }
  }
  return n;
}

/** Deletes the files whose retention has passed (job outputs, selfies, erased users' files) and marks them deleted. Up to 200 per pass. */
export async function sweepExpiredFiles(c: HandlerCtx): Promise<number> {
  const rows = await c.port.query('jobs', 'select source, id, path from jobs.files_to_delete limit 200');
  let n = 0;
  for (const r of rows) {
    try {
      // paths are relative to MEDIA_DIR; one that escapes it is never touched and never retried
      await rm(resolveInside(c.mediaDir, String(r['path'])), { force: true });
    } catch (e) {
      c.log(`file sweep: ${String(r['source'])} ${String(r['id'])} not removed (${e instanceof Error ? e.message.slice(0, 80) : 'error'})`);
      if (!(e instanceof Error) || !/escapes/.test(e.message)) continue;
    }
    await c.port.query('jobs', 'select jobs.mark_file_deleted($1, $2)', [r['source'], r['id']]);
    n++;
  }
  return n + (await sweepStaleSelfies(c.mediaDir));
}
