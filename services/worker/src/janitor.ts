import { readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { INPUT_SUBDIR, OUT_SUBDIR } from './handlers.js';

/** Removes selfie inputs (and abandoned *.tmp outputs) older than maxAgeMs. Returns removed file names. */
export async function sweep(mediaDir: string, maxAgeMs: number, now = Date.now()): Promise<string[]> {
  const removed: string[] = [];
  for (const [sub, only] of [[INPUT_SUBDIR, null], [OUT_SUBDIR, '.tmp']] as const) {
    const dir = join(mediaDir, sub);
    const names = await readdir(dir).catch(() => [] as string[]);
    for (const n of names) {
      if (only && !n.endsWith(only)) continue;
      const p = join(dir, n);
      const s = await stat(p).catch(() => null);
      if (s?.isFile() && now - s.mtimeMs > maxAgeMs) {
        await rm(p, { force: true });
        removed.push(`${sub}/${n}`);
      }
    }
  }
  return removed;
}
