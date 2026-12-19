import { createHash } from 'node:crypto';
import { readFile, realpath, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import type { Context, Hono } from 'hono';
import type { AppEnv, Deps } from '../http.ts';

/** Where Telegram may frame the Mini App: the web clients. The native clients use a WebView and are not subject to frame-ancestors. */
export const FRAME_ANCESTORS = "frame-ancestors https://web.telegram.org https://*.web.telegram.org https://telegram.org";
// Telegram's own script is allowed; everything else must come from this origin. Inline styles: the UI libraries set style attributes.
// Images also from https://t.me: the person's own Telegram photo (initData photo_url) on the profile button (owner decision 22, 2026-12-19).
export const APP_CSP = [
  "default-src 'self'", "script-src 'self' https://telegram.org", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob: https://t.me",
  "font-src 'self' data:", "media-src 'self' blob:", "worker-src 'self' blob:", "connect-src 'self'",
  "object-src 'none'", "base-uri 'none'", "form-action 'none'", FRAME_ANCESTORS,
].join('; ');

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8', '.map': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.mp4': 'video/mp4', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm',
};
// Vite names built assets assets/<name>-<hash>.<ext>: the hash changes with the content, so they can be cached for a year
const HASHED = /^assets\/[^/]+-[A-Za-z0-9_-]{8,}\.[a-z0-9]+$/;

/** Serves the built Mini App under /app/ (MINIAPP_DIST_DIR) and the admin app under /admin/ (ADMIN_DIST_DIR); each is off when its directory is unset. Not Hono routes (`app.use`): not part of the JSON API and not in the OpenAPI document. */
export function registerStatic(app: Hono<AppEnv>, { config }: Deps): void {
  mountStatic(app, '/app', config.MINIAPP_DIST_DIR);
  mountStatic(app, '/admin', config.ADMIN_DIST_DIR);
}

function mountStatic(app: Hono<AppEnv>, prefix: '/app' | '/admin', distDir: string | undefined): void {
  if (!distDir) return;
  const root = resolve(distDir);
  const rootReal = realpath(root);   // resolved once; a missing dist directory makes every request answer 404 instead of crashing the API

  const headers = (type: string, cache: string, etag: string): Record<string, string> => ({
    'content-type': type, 'cache-control': cache, etag, 'content-security-policy': APP_CSP, 'x-content-type-options': 'nosniff',
  });

  async function find(rel: string): Promise<string | null> {
    const base = await rootReal.catch(() => null);
    if (!base) return null;
    const real = await realpath(resolve(root, rel)).catch(() => null);
    // lexical AND real path must stay inside the directory: a symlink in dist cannot lead out of it
    if (!real || (real !== base && !real.startsWith(base + sep))) return null;
    return (await stat(real).catch(() => null))?.isFile() ? real : null;
  }

  const handler = async (c: Context<AppEnv>) => {
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD') return c.json({ error: 'NOT_FOUND' }, 404);
    if (c.req.path === prefix) return c.redirect(`${prefix}/`, 308);
    let rel: string;
    try { rel = decodeURIComponent(c.req.path.slice(prefix.length + 1)); } catch { return c.json({ error: 'NOT_FOUND' }, 404); }
    if (rel.includes('\0') || rel.includes('\\') || rel.split('/').includes('..')) return c.json({ error: 'NOT_FOUND' }, 404);
    let file = rel === '' ? null : await find(rel);
    // SPA fallback only for page routes (no file extension): a missing asset must stay a 404, not an HTML page that fails to parse as a script
    if (!file && extname(rel) === '') file = await find('index.html');
    if (!file) return c.json({ error: 'NOT_FOUND' }, 404);
    const body = await readFile(file);
    const etag = `"${createHash('sha256').update(body).digest('base64url').slice(0, 27)}"`;
    const cache = HASHED.test(rel) ? 'public, max-age=31536000, immutable' : 'no-cache';   // index.html and the page-route fallback never match the hashed pattern
    const h = headers(TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream', cache, etag);
    if (c.req.header('if-none-match') === etag) return new Response(null, { status: 304, headers: h });
    return new Response(c.req.method === 'HEAD' ? null : body, { headers: h });
  };
  app.use(`${prefix}/*`, handler);   // Hono's `<prefix>/*` also matches `<prefix>` itself
}
