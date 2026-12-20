import { isLoadTestUser } from '@archajon/shared';

// Telegram profile photos for the friends' balls (owner decision 32): the Telegram Bot API calls live behind this port so tests use a fake.
export interface AvatarPort {
  /** The user's Telegram profile photo as JPEG bytes, or null when there is no photo or Telegram fails. */
  fetchPhoto(telegramUserId: number): Promise<Uint8Array | null>;
}

interface PhotoSize { file_id?: string; width?: number; height?: number }

/** The smallest photo at least 160 px on both sides; the largest one when every size is smaller. */
export function pickPhotoFileId(photos: readonly (readonly PhotoSize[])[]): string | null {
  const sizes = (photos[0] ?? []).filter((p): p is PhotoSize & { file_id: string; width: number; height: number } =>
    typeof p.file_id === 'string' && typeof p.width === 'number' && typeof p.height === 'number');
  if (sizes.length === 0) return null;
  const big = sizes.filter((p) => p.width >= 160 && p.height >= 160).sort((a, b) => a.width * a.height - b.width * b.height || a.width - b.width);
  const pick = big[0] ?? [...sizes].sort((a, b) => b.width * b.height - a.width * a.height || b.width - a.width)[0];
  return pick?.file_id ?? null;
}

export function telegramAvatarPort(botToken: string, f: typeof fetch = fetch): AvatarPort {
  const base = 'https://api.telegram.org';
  const call = async (method: string, body: unknown): Promise<unknown> => {
    const res = await f(`${base}/bot${botToken}/${method}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const json = (await res.json().catch(() => null)) as { ok?: boolean; result?: unknown } | null;
    return json?.ok ? json.result : null;
  };
  return {
    async fetchPhoto(telegramUserId) {
      if (isLoadTestUser(telegramUserId)) return null;   // a synthetic load-test person: never ask Telegram
      try {
        // getUserProfilePhotos answers { total_count, photos: PhotoSize[][] }; limit 1 leaves one photo in the list
        const result = await call('getUserProfilePhotos', { user_id: telegramUserId, limit: 1 }) as { photos?: PhotoSize[][] } | PhotoSize[][] | null;
        const photos = Array.isArray(result) ? result : result?.photos ?? [];
        const fileId = pickPhotoFileId(photos);
        if (!fileId) return null;
        const file = await call('getFile', { file_id: fileId }) as { file_path?: string } | null;
        if (!file?.file_path) return null;
        // never log the token or the file URL
        const res = await f(`${base}/file/bot${botToken}/${file.file_path}`, { signal: AbortSignal.timeout(8000) });
        if (!res.ok) return null;
        const bytes = new Uint8Array(await res.arrayBuffer());
        return bytes.length > 0 ? bytes : null;
      } catch {
        return null;
      }
    },
  };
}

export const AVATAR_CACHE_MAX = 500;
export const AVATAR_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

/** LRU cache of avatar bytes, including null = "no photo". */
export class AvatarCache {
  private entries = new Map<number, { at: number; bytes: Uint8Array | null }>();
  constructor(private readonly now: () => number) {}
  /** undefined = miss, null = cached "no photo". */
  get(key: number): Uint8Array | null | undefined {
    const e = this.entries.get(key);
    if (!e) return undefined;
    if (this.now() - e.at >= AVATAR_CACHE_TTL_MS) { this.entries.delete(key); return undefined; }
    this.entries.delete(key);
    this.entries.set(key, e);
    return e.bytes;
  }
  set(key: number, bytes: Uint8Array | null): void {
    if (this.entries.has(key)) this.entries.delete(key);
    this.entries.set(key, { at: this.now(), bytes });
    while (this.entries.size > AVATAR_CACHE_MAX) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }
  get size(): number { return this.entries.size; }
}
