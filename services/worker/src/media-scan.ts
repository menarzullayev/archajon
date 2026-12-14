import { inspectBytes, type ScanOptions } from './scan.js';
import type { MaintenancePort } from './scheduler.js';

export const MEDIA_MAX_BYTES = 20_000_000;
const MAX_PER_TICK = 10;
const MIME_FOR_KIND: Record<string, ReadonlySet<string>> = {
  voice: new Set(['audio/ogg']),
  video: new Set(['video/mp4', 'video/webm']),
};

/** Telegram Bot API file download (getFile + file path). The token is only ever used to build the two URLs and is never logged. */
export function telegramFiles(token: string, fetchImpl: typeof fetch = fetch) {
  return {
    /** null = the file is gone or not allowed (HTTP 4xx); throws on network/5xx errors so the caller retries later. */
    async download(fileId: string): Promise<Uint8Array | null> {
      const info = await fetchImpl(`https://api.telegram.org/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`, { signal: AbortSignal.timeout(15_000) });
      if (info.status >= 400 && info.status < 500) return null;
      if (!info.ok) throw new Error(`telegram getFile failed (HTTP ${info.status})`);
      const j = (await info.json()) as { ok?: boolean; result?: { file_path?: string; file_size?: number } };
      const path = j.result?.file_path;
      if (!j.ok || !path) return null;
      if ((j.result?.file_size ?? 0) > MEDIA_MAX_BYTES) return null;
      const res = await fetchImpl(`https://api.telegram.org/file/bot${token}/${path}`, { signal: AbortSignal.timeout(60_000) });
      if (res.status >= 400 && res.status < 500) return null;
      if (!res.ok) throw new Error(`telegram file download failed (HTTP ${res.status})`);
      return new Uint8Array(await res.arrayBuffer());
    },
  };
}

interface Ctx { port: MaintenancePort; files: { download(fileId: string): Promise<Uint8Array | null> }; engine?: ScanOptions['engine']; log: (m: string) => void }

/** Scans pending letter media: the real type must match the declared kind, then size, hash and (when configured) the antivirus engine. */
export async function scanLetterMedia(c: Ctx): Promise<number> {
  const rows = await c.port.query('core', 'select id, tg_file_id, kind from core.claim_pending_media($1)', [MAX_PER_TICK]);
  let decided = 0;
  for (const r of rows) {
    const id = Number(r['id']); const kind = String(r['kind']);
    try {
      const bytes = await c.files.download(String(r['tg_file_id']));
      let status: 'clean' | 'blocked'; let mime: string | null = null; let sha: string | null = null; let note: string | null;
      if (!bytes) { status = 'blocked'; note = 'file is not available from Telegram'; }
      else {
        const allowed = MIME_FOR_KIND[kind] ?? new Set<string>();
        const v = await inspectBytes(bytes, { maxBytes: MEDIA_MAX_BYTES, allowedMime: allowed, scriptMarkers: false, ...(c.engine ? { engine: c.engine } : {}) });
        status = v.status; mime = v.mime; sha = v.sha256; note = v.note;
      }
      await c.port.query('core', 'select core.record_media_scan($1, $2, $3, $4, $5)', [id, status, mime, sha, note]);
      decided++;
    } catch (e) {
      // network trouble or the engine being down: the file stays pending and its lease expires, so a later tick tries again
      c.log(`media ${id}: scan postponed (${e instanceof Error ? e.message.slice(0, 120) : 'error'})`);
    }
  }
  return decided;
}
