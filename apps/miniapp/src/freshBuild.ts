// A Telegram Mini App can stay open in the background for hours, so after a deploy it would keep running the old build.
// Each time the app comes back to the front (and every 15 minutes), the server's index.html is read again (no-store). If its entry
// script differs from the one running, the app reloads, but only on a tab screen, where nothing typed or half-answered is lost;
// elsewhere it waits for the next tab screen. reloadForChunk keeps the one-reload-a-minute guard (owner decision 96).
const ENTRY = /\/assets\/index-[\w-]+\.js/;
export const entryOf = (html: string): string | null => ENTRY.exec(html)?.[0] ?? null;

/** The hashed entry script this page runs; null on the dev server (no hashed entry), where nothing is checked. */
export function runningEntry(doc: Document = document): string | null {
  for (const s of doc.querySelectorAll<HTMLScriptElement>('script[type="module"][src]')) { const e = entryOf(s.src); if (e) return e; }
  return null;
}

/** True when the server already has another build than the one running. Any failure (offline, an error page) is "no". */
export async function newBuildWaiting(fetchFn: typeof fetch = fetch, base: string = import.meta.env.BASE_URL, running: string | null = runningEntry()): Promise<boolean> {
  if (!running) return false;
  try {
    const r = await fetchFn(base, { cache: 'no-store' });
    if (!r.ok) return false;
    const e = entryOf(await r.text());
    return e !== null && e !== running;
  } catch { return false; }
}
