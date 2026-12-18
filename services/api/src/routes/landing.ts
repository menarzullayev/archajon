import { createHash } from 'node:crypto';
import { readFile, realpath, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import type { Context, Hono } from 'hono';
import type { AppEnv, Deps } from '../http.ts';
import { daysToNewYear, playersReader, PLAYERS_MIN_SHOWN } from '../public-stats.ts';
import { chooseLang } from './legal.ts';

/** The landing page loads only its own files: its script, stylesheet, fonts and pictures. Nobody frames it. WebGL needs nothing extra. */
export const LANDING_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const TYPES: Record<string, string> = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.txt': 'text/plain; charset=utf-8' };
const HASHED = /^assets\/[^/]+-[A-Za-z0-9_-]{8,}\.[a-z0-9]+$/;   // Vite hashes these names with their content: one year, immutable
export { COUNTDOWN_MAX_DAYS, PLAYERS_CACHE_MS, PLAYERS_MIN_SHOWN } from '../public-stats.ts';

/** Whole days to 1 January in Tashkent, null outside the window (the rule lives in public-stats.ts). */
export const landingDays = daysToNewYear;

/** The number with a no-break space between thousands, as the bot prints it. */
export const groupThousands = (n: number): string => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');

/** Fills the placeholders `apps/landing/src/page.ts` leaves in the built page. Exported for tests. */
export function fill(html: string, v: { base: string; players: number | null; days: number | null }): string {
  const shown = v.players !== null && v.players > PLAYERS_MIN_SHOWN;
  return html
    .replaceAll('@@BASE@@', v.base)
    .replaceAll('@@PH@@', shown ? '' : 'hidden').replaceAll('@@PLAYERS@@', shown ? groupThousands(v.players!) : '')
    .replaceAll('@@DH@@', v.days === null ? 'hidden' : '').replaceAll('@@DAYS@@', v.days === null ? '' : String(v.days));
}

/**
 * Serves the built landing page (LANDING_DIST_DIR, from `pnpm --filter @archajon/landing build`): `/` in the language of `?lang=` or Accept-Language, its files under `/l/`. Off when the directory is unset.
 * Only names from a fixed list reach the disk for pages; files are checked to stay inside the directory. Not part of the JSON API (not in OpenAPI).
 */
export function registerLanding(app: Hono<AppEnv>, { config, sql, now }: Deps): void {
  if (!config.LANDING_DIST_DIR) return;
  const root = resolve(config.LANDING_DIST_DIR);
  const rootReal = realpath(root);
  rootReal.catch(() => {});   // a missing build is answered per request (404); until the first request the rejection must not count as unhandled

  const countPlayers = playersReader(sql, now);

  const find = async (rel: string): Promise<string | null> => {
    const b = await rootReal.catch(() => null);
    if (!b) return null;
    const real = await realpath(resolve(root, rel)).catch(() => null);
    if (!real || (real !== b && !real.startsWith(b + sep))) return null;   // lexical AND real path stay inside the directory
    return (await stat(real).catch(() => null))?.isFile() ? real : null;
  };
  const headers = (type: string, cache: string, etag: string, extra: Record<string, string> = {}): Record<string, string> => (
    { 'content-type': type, 'cache-control': cache, etag, 'content-security-policy': LANDING_CSP, 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'strict-origin-when-cross-origin', ...extra });

  const page = async (c: Context<AppEnv>): Promise<Response> => {
    const lang = chooseLang(c.req.query('lang'), c.req.header('accept-language'));
    const file = await find(`pages/${lang}.html`);
    if (!file) return c.json({ error: 'NOT_FOUND' }, 404);
    const html = fill((await readFile(file, 'utf8')), { base: config.PUBLIC_BASE_URL ?? new URL(c.req.url).origin, players: await countPlayers(), days: landingDays(now()) });
    const etag = `"${createHash('sha256').update(html).digest('base64url').slice(0, 27)}"`;
    // the body changes with the language, the player count and the day: revalidate every time, the ETag keeps it cheap
    const h = headers('text/html; charset=utf-8', 'no-cache', etag, { vary: 'Accept-Language', 'content-language': lang });
    if (c.req.header('if-none-match') === etag) return new Response(null, { status: 304, headers: h });
    return new Response(c.req.method === 'HEAD' ? null : html, { headers: h });
  };
  app.get('/', page);

  app.get('/l/*', async (c) => {
    let rel: string;
    try { rel = decodeURIComponent(c.req.path.slice('/l/'.length)); } catch { return c.json({ error: 'NOT_FOUND' }, 404); }
    if (rel === '' || rel.startsWith('pages/') || rel.startsWith('.') || rel.includes('\0') || rel.includes('\\') || rel.split('/').includes('..')) return c.json({ error: 'NOT_FOUND' }, 404);   // built pages are served only through `/`
    const file = await find(rel);
    if (!file) return c.json({ error: 'NOT_FOUND' }, 404);
    const body = await readFile(file);
    const etag = `"${createHash('sha256').update(body).digest('base64url').slice(0, 27)}"`;
    const h = headers(TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream', HASHED.test(rel) ? 'public, max-age=31536000, immutable' : 'public, max-age=3600', etag);
    if (c.req.header('if-none-match') === etag) return new Response(null, { status: 304, headers: h });
    return new Response(c.req.method === 'HEAD' ? null : body, { headers: h });
  });
}
