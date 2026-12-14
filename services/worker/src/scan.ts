import { createHash } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type postgres from 'postgres';
import { PermanentError, resolveInside } from './params.js';
import { inputsDir } from './handlers.js';

/**
 * Upload checks for user-supplied inputs (selfies). This is validation, NOT an antivirus: it checks size, the real file type
 * (magic bytes, not the extension), embedded script markers and a list of hashes already blocked. A real engine can be plugged in
 * through `engine` (e.g. a clamd client); without one the verdict says so in `note`.
 */
export interface ScanOptions { maxBytes: number; allowedMime: ReadonlySet<string>; /** false for audio/video: random binary may contain markup-like bytes. Default true. */ scriptMarkers?: boolean; engine?: (bytes: Uint8Array) => Promise<{ infected: boolean; name?: string }> }
export interface ScanVerdict { status: 'clean' | 'blocked'; mime: string | null; sha256: string; bytes: number; note: string | null }

export const DEFAULT_INPUT_OPTIONS: ScanOptions = { maxBytes: 10_000_000, allowedMime: new Set(['image/jpeg', 'image/png', 'image/webp']) };

const startsWith = (b: Uint8Array, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v);
const ascii = (b: Uint8Array, s: string, at = 0) => [...s].every((c, i) => b[at + i] === c.charCodeAt(0));

/** The real type from the first bytes; null when it is not one of the supported media types. */
export function detectMime(b: Uint8Array): string | null {
  if (startsWith(b, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (ascii(b, 'RIFF') && ascii(b, 'WEBP', 8)) return 'image/webp';
  if (ascii(b, 'ftyp', 4)) return 'video/mp4';
  if (ascii(b, 'OggS')) return 'audio/ogg';
  if (startsWith(b, [0x1a, 0x45, 0xdf, 0xa3])) return 'video/webm';
  return null;
}

// what must never hide inside a "picture": scripts and markup that a viewer or a proxy could execute
const SCRIPT_MARKERS = [/<\?php/i, /<script[\s>]/i, /<html[\s>]/i, /<svg[\s>]/i, /#!\/(?:usr\/)?bin\//];

export async function inspectBytes(bytes: Uint8Array, o: ScanOptions): Promise<ScanVerdict> {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const verdict = (status: ScanVerdict['status'], mime: string | null, note: string | null): ScanVerdict => ({ status, mime, sha256, bytes: bytes.byteLength, note });
  if (bytes.byteLength === 0) return verdict('blocked', null, 'empty file');
  if (bytes.byteLength > o.maxBytes) return verdict('blocked', null, `larger than ${o.maxBytes} bytes`);
  const mime = detectMime(bytes);
  if (!mime) return verdict('blocked', null, 'unsupported file type');
  if (!o.allowedMime.has(mime)) return verdict('blocked', mime, `type ${mime} is not allowed here`);
  if (o.scriptMarkers !== false) {
    const text = Buffer.from(bytes.subarray(0, 1_000_000)).toString('latin1');
    if (SCRIPT_MARKERS.some((re) => re.test(text))) return verdict('blocked', mime, 'embedded script markers');
  }
  if (o.engine) {
    const r = await o.engine(bytes);
    if (r.infected) return verdict('blocked', mime, `engine: ${r.name ?? 'infected'}`.slice(0, 200));
    return verdict('clean', mime, null);
  }
  return verdict('clean', mime, 'type and size checked; no antivirus engine configured');
}

/** Scans the input file of a job (path relative to MEDIA_DIR/inputs), records the verdict and deletes a blocked file. Throws PermanentError when blocked. */
export async function scanJobInput(sql: postgres.Sql, o: { jobId: string; relPath: string; mediaDir: string; options?: ScanOptions }): Promise<ScanVerdict> {
  const options = o.options ?? DEFAULT_INPUT_OPTIONS;
  const abs = resolveInside(inputsDir(o.mediaDir), o.relPath);
  const bytes = await readFile(abs).catch(() => { throw new PermanentError('input file missing'); });
  let v = await inspectBytes(bytes, options);
  if (v.status === 'clean') {
    const [bad] = await sql`select 1 from jobs.job_inputs where sha256 = ${v.sha256} and scan_status = 'blocked' limit 1`;
    if (bad) v = { ...v, status: 'blocked', note: 'this file was blocked before' };
  }
  await record(sql, o.jobId, o.relPath, v);
  if (v.status === 'blocked') {
    await rm(abs, { force: true });
    throw new PermanentError(`input rejected: ${v.note}`);
  }
  return v;
}

async function record(sql: postgres.Sql, jobId: string, relPath: string, v: ScanVerdict): Promise<void> {
  const [row] = await sql<{ id: number; scan_status: string }[]>`select id, scan_status from jobs.job_inputs where job_id = ${jobId} and path = ${relPath} and deleted_at is null limit 1`;
  if (row?.scan_status === 'blocked') return;   // blocked is final
  if (row) {
    await sql`update jobs.job_inputs set bytes = ${v.bytes}, mime = ${v.mime}, sha256 = ${v.sha256}, scan_status = ${v.status}, scanned_at = coalesce(scanned_at, now()) where id = ${row.id}`;
  } else {
    // selfies live at most 24 h (jobs.job_inputs check); the janitor deletes them after the job anyway
    await sql`insert into jobs.job_inputs(job_id, path, expires_at, bytes, mime, sha256, scan_status, scanned_at)
              values (${jobId}, ${relPath}, now() + interval '23 hours', ${v.bytes}, ${v.mime}, ${v.sha256}, ${v.status}, now())`;
  }
}

/** Scans rows that an uploader registered as 'pending' (file already stored under MEDIA_DIR/inputs). Returns how many it decided. */
export async function scanPendingInputs(sql: postgres.Sql, o: { mediaDir: string; limit?: number; options?: ScanOptions }): Promise<number> {
  const options = o.options ?? DEFAULT_INPUT_OPTIONS;
  let n = 0;
  await sql.begin(async (tx) => {
    const rows = await tx<{ id: number; path: string }[]>`select id, path from jobs.job_inputs where scan_status = 'pending' and deleted_at is null order by id limit ${o.limit ?? 20} for update skip locked`;
    for (const r of rows) {
      const abs = join(inputsDir(o.mediaDir), r.path);
      let v: ScanVerdict | null = null;
      try { v = await inspectBytes(await readFile(resolveInside(inputsDir(o.mediaDir), r.path)), options); } catch { /* unreadable: blocked below */ }
      if (v?.status === 'clean') {
        const [bad] = await tx`select 1 from jobs.job_inputs where sha256 = ${v.sha256} and scan_status = 'blocked' limit 1`;
        if (bad) v = { ...v, status: 'blocked', note: 'this file was blocked before' };
      }
      const status = v?.status ?? 'blocked';
      await tx`update jobs.job_inputs set bytes = ${v?.bytes ?? null}, mime = ${v?.mime ?? null}, sha256 = ${v?.sha256 ?? null}, scan_status = ${status}, scanned_at = now() where id = ${r.id}`;
      if (status === 'blocked') await rm(abs, { force: true });
      n++;
    }
  });
  return n;
}
