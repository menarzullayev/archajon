import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { LANGS, LEGAL_KINDS, type Lang } from '@archajon/shared';
import type { Context, Hono } from 'hono';
import type { AppEnv, Deps } from '../http.ts';

/** The published legal pages carry no script, no inline style and no external request: one same-origin stylesheet is all they load. Not framed by anyone (they open in the browser via Telegram's openLink). */
export const LEGAL_CSP = "default-src 'none'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const isLang = (s: string | undefined): s is Lang => (LANGS as readonly string[]).includes(s ?? '');

/** ?lang=xx (when supported), else the best supported language of Accept-Language (q-weighted, regional tags count as their primary subtag), else uz. */
export function chooseLang(query: string | undefined, acceptLanguage: string | undefined): Lang {
  if (isLang(query)) return query;
  const ranked = (acceptLanguage ?? '').split(',').map((part, i) => {
    const [tag = '', ...params] = part.trim().split(';');
    const q = Number(params.map((p) => /^\s*q=(.*?)\s*$/.exec(p)?.[1]).find((v) => v !== undefined) ?? 1);
    return { lang: tag.trim().toLowerCase().split('-')[0], q: Number.isFinite(q) ? q : 0, i };
  }).filter((r) => r.q > 0).sort((a, b) => b.q - a.q || a.i - b.i);
  return ranked.find((r) => isLang(r.lang))?.lang as Lang | undefined ?? 'uz';
}

/** Serves the built legal pages (LEGAL_DIST_DIR, from `pnpm --filter @archajon/api build:legal`): GET /privacy and /terms redirect to the stable /<kind>/<lang>; off when the directory is unset. Only names from a fixed list reach the disk, so there is no path to escape. */
export function registerLegal(app: Hono<AppEnv>, { config }: Deps): void {
  if (!config.LEGAL_DIST_DIR) return;
  const root = resolve(config.LEGAL_DIST_DIR);

  const send = async (c: Context<AppEnv>, rel: string, type: string, lang?: Lang): Promise<Response> => {
    const body = await readFile(join(root, rel)).catch(() => null);   // a missing build answers 404 instead of crashing the API
    if (!body) return c.json({ error: 'NOT_FOUND' }, 404);
    const etag = `"${createHash('sha256').update(body).digest('base64url').slice(0, 27)}"`;
    const headers: Record<string, string> = {
      'content-type': type, 'cache-control': 'no-cache', etag, 'content-security-policy': LEGAL_CSP, 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff',
      ...(lang ? { 'content-language': lang } : {}),
    };
    if (c.req.header('if-none-match') === etag) return new Response(null, { status: 304, headers });
    return new Response(c.req.method === 'HEAD' ? null : body, { headers });
  };

  for (const kind of LEGAL_KINDS) {
    app.get(`/${kind}`, (c) => {
      const lang = chooseLang(c.req.query('lang'), c.req.header('accept-language'));
      return new Response(null, { status: 302, headers: { location: `/${kind}/${lang}`, vary: 'Accept-Language', 'cache-control': 'private, no-cache' } });
    });
    app.get(`/${kind}/legal.css`, (c) => send(c, `${kind}/legal.css`, 'text/css; charset=utf-8'));   // registered before :lang, which would not match it anyway
    app.get(`/${kind}/:lang`, (c) => {
      const lang = c.req.param('lang');
      return isLang(lang) ? send(c, `${kind}/${lang}.html`, 'text/html; charset=utf-8', lang) : Response.json({ error: 'NOT_FOUND' }, { status: 404 });
    });
  }
}
