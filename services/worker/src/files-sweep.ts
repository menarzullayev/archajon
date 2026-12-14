import { rm } from 'node:fs/promises';
import type { HandlerCtx } from './scheduler.js';
import { resolveInside } from './params.js';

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
  return n;
}
