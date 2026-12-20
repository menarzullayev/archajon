// A deploy replaces the hashed chunks: a tab opened before it asks for a chunk that is gone. One reload picks up the new build;
// a second failure inside a minute shows the app's own error page instead of a loop (owner decision 96).
const KEY = 'archajon.chunk-reload';
const WINDOW_MS = 60_000;

export function isChunkError(e: unknown): boolean {
  const text = e instanceof Error ? e.message : String(e ?? '');
  return /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|ChunkLoadError/i.test(text);
}

/** Starts a reload when none happened in the last minute; false means the reload already happened, so the error shows. */
export function reloadForChunk(reload: () => void = () => window.location.reload(), now: number = Date.now()): boolean {
  try {
    const last = Number(sessionStorage.getItem(KEY) ?? 0);
    if (last && now - last < WINDOW_MS) return false;
    sessionStorage.setItem(KEY, String(now));
  } catch {
    return false;   // no storage: no reload loop protection, so no reload
  }
  reload();
  return true;
}

/** Wraps a dynamic import for React.lazy: a chunk that vanished triggers the one reload, then the error goes to the route error page. */
export function chunkLoader<T>(load: () => Promise<T>, reload?: () => void, now?: number): () => Promise<T> {
  return () => load().catch((e: unknown) => {
    if (isChunkError(e) && reloadForChunk(reload, now)) return new Promise<T>(() => {});   // the page is reloading
    throw e;
  });
}
