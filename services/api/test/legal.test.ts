// Published legal texts: the files in legal/, the HTML renderer, and the /privacy and /terms routes (LEGAL_DIST_DIR, off when unset).
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { LANGS, LEGAL_KINDS, LEGAL_VERSION, dirOf } from '@archajon/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inline, problemsOf, renderCss, renderMarkdown, renderPage, shapeOf } from '../src/legal-render.ts';
import { LEGAL_CSP, chooseLang } from '../src/routes/legal.ts';
import { makeEnv, type Env } from './helpers.ts';

const repo = resolve(import.meta.dirname, '../../..');
const md = (k: string, l: string): string => readFileSync(join(repo, 'legal', `${k}.${l}.md`), 'utf8').replace(/\r\n/g, '\n');
const tokens = JSON.parse(readFileSync(join(repo, 'docs/design/tokens.json'), 'utf8'));
const titles = (l: string) => Object.fromEntries(LEGAL_KINDS.map((k) => [k, renderMarkdown(md(k, l)).title])) as Record<(typeof LEGAL_KINDS)[number], string>;

const base = mkdtempSync(join(tmpdir(), 'archajon-legal-'));
const dist = join(base, 'dist');
for (const k of LEGAL_KINDS) {
  mkdirSync(join(dist, k), { recursive: true });
  writeFileSync(join(dist, k, 'legal.css'), renderCss(tokens));
  for (const l of LANGS) writeFileSync(join(dist, k, `${l}.html`), renderPage(k, l, md(k, l), titles(l)));
}

writeFileSync(join(base, 'outside.html'), '<p>TOP-SECRET</p>');   // next to dist: reachable only by climbing out of <dist>/<kind>/

let env: Env, off: Env, missing: Env;
beforeAll(async () => { env = await makeEnv({ LEGAL_DIST_DIR: dist }); off = await makeEnv(); missing = await makeEnv({ LEGAL_DIST_DIR: join(base, 'nope') }); });
afterAll(async () => { await env.close(); await off.close(); await missing.close(); rmSync(base, { recursive: true, force: true }); });
const get = (path: string, init: RequestInit = {}, e: Env = env) => e.app.request(path, init);
const h = (r: Response, n: string) => r.headers.get(n);

describe('the published texts in legal/', () => {
  it('exist for every kind and language, carry the current version, have no draft marker and the same structure as English', () => {
    for (const k of LEGAL_KINDS) for (const l of LANGS) {
      expect(problemsOf(md(k, l)), `${k}.${l}`).toEqual([]);
      expect(shapeOf(md(k, l)), `${k}.${l} structure`).toBe(shapeOf(md(k, 'en')));
    }
  });

  it('the version people accept is one value: the API default for terms and privacy is LEGAL_VERSION', async () => {
    expect([env.config.CONSENT_TERMS_VERSION, env.config.CONSENT_PRIVACY_VERSION]).toEqual([LEGAL_VERSION, LEGAL_VERSION]);
    expect(LEGAL_VERSION).toBe('2026-12-16');
  });

  it('never carries a personal tax or passport number', () => {
    for (const k of LEGAL_KINDS) for (const l of LANGS) expect(md(k, l), `${k}.${l}`).not.toMatch(/\b\d{9}\b|\b[A-Z]{2}\s?\d{7}\b|\bSTIR\b|\bINN\b|\bИНН\b/);
  });

  it('problemsOf catches a missing version, a leftover marker and a missing title', () => {
    expect(problemsOf('# T\n\nVersion: 2020-01-01')).toHaveLength(1);
    expect(problemsOf(`# T\n\nVersion: ${LEGAL_VERSION} [LAWYER: check]`)).toHaveLength(1);
    expect(problemsOf(`> DRAFT\n\n: ${LEGAL_VERSION}`)).toHaveLength(2);
    expect(problemsOf(`# T\n\nVersion: ${LEGAL_VERSION}`)).toEqual([]);
  });
});

describe('markdown renderer', () => {
  it('headings, paragraphs, lists, tables, bold, code and e-mail links; everything else is escaped', () => {
    const { title, body } = renderMarkdown('# A <b>\n\nline one\nline two with **bold** and `/stop <x>`\n\n- one\n- two\n\n| H1 | H2 |\n|---|---|\n| a | **b** |\n\n## 2. Next\nmail me@example.org');
    expect(title).toBe('A <b>');
    expect(body).toContain('<h1>A &lt;b&gt;</h1>');
    expect(body).toContain('<p>line one line two with <strong>bold</strong> and <code>/stop &lt;x&gt;</code></p>');
    expect(body).toContain('<ul><li>one</li><li>two</li></ul>');
    expect(body).toContain('<th scope="col">H1</th><th scope="col">H2</th>');
    expect(body).toContain('<td>a</td><td><strong>b</strong></td>');
    expect(body).toContain('<h2>2. Next</h2>');
    expect(body).toContain('<!--email_off--><a href="mailto:me@example.org">me@example.org</a><!--/email_off-->');
    expect(inline('<script>alert(1)</script> "x"')).toBe('&lt;script&gt;alert(1)&lt;/script&gt; &quot;x&quot;');
  });

  it('a page has no script, no inline style, no external request; RTL for Arabic; a switcher to every language; the other document linked', () => {
    for (const k of LEGAL_KINDS) for (const l of LANGS) {
      const html = renderPage(k, l, md(k, l), titles(l));
      expect(html, `${k}.${l}`).not.toMatch(/<script|\sstyle=|<iframe|<img|\son\w+=/i);
      expect([...html.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]!).filter((u) => !u.startsWith('/') && !u.startsWith('mailto:')), `${k}.${l}`).toEqual([]);
      expect(html).toContain(`<html lang="${l}" dir="${dirOf(l)}">`);
      for (const other of LANGS) expect(html).toContain(`href="/${k}/${other}"`);
      expect(html).toContain(`href="/${k === 'privacy' ? 'terms' : 'privacy'}/${l}"`);
      expect(html).toContain(`aria-current="page"`);
    }
    expect(renderPage('terms', 'ar', md('terms', 'ar'), titles('ar'))).toContain('dir="rtl"');
  });

  it('the stylesheet uses the design tokens, follows prefers-color-scheme and makes no request', () => {
    const css = renderCss(tokens);
    expect(css).toContain(tokens.color.light.bg);
    expect(css).toMatch(/@media \(prefers-color-scheme:dark\)\{:root\{[^}]*#012727/);
    expect(css).not.toMatch(/url\(|@import|@font-face/);
  });
});

describe('language choice', () => {
  it('?lang wins when supported; else the best Accept-Language by q; regional tags count; else uz', () => {
    expect(chooseLang('ar', 'ru')).toBe('ar');
    expect(chooseLang('xx', 'ru')).toBe('ru');
    expect(chooseLang(undefined, 'ru-RU,ru;q=0.9,en;q=0.8')).toBe('ru');
    expect(chooseLang(undefined, 'fr, kk;q=0.5, tr;q=0.7')).toBe('tr');
    expect(chooseLang(undefined, 'en;q=0, tg-TJ;q=0.1')).toBe('tg');
    expect(chooseLang(undefined, 'EN-us')).toBe('en');
    expect(chooseLang(undefined, 'fr, de;q=0.5, *')).toBe('uz');
    expect(chooseLang(undefined, 'en;q=0')).toBe('uz');
    expect(chooseLang(undefined, 'en;q=abc, ru;q=0.2')).toBe('ru');
    expect(chooseLang(undefined, undefined)).toBe('uz');
  });
});

describe('/privacy and /terms', () => {
  it('/<kind>/<lang> serves the page: type, no-cache, ETag, language, strict CSP, nosniff', async () => {
    for (const k of LEGAL_KINDS) for (const l of LANGS) {
      const r = await get(`/${k}/${l}`);
      expect(r.status, `${k}/${l}`).toBe(200);
      expect([h(r, 'content-type'), h(r, 'cache-control'), h(r, 'content-language'), h(r, 'content-security-policy'), h(r, 'x-frame-options'), h(r, 'x-content-type-options')])
        .toEqual(['text/html; charset=utf-8', 'no-cache', l, LEGAL_CSP, 'DENY', 'nosniff']);
      expect(h(r, 'etag')).toMatch(/^"[A-Za-z0-9_-]{27}"$/);
      expect(await r.text()).toContain(`<html lang="${l}"`);
    }
    expect(LEGAL_CSP).toBe("default-src 'none'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  });

  it('the stylesheet is served under both kinds, as CSS, revalidated', async () => {
    for (const k of LEGAL_KINDS) {
      const r = await get(`/${k}/legal.css`);
      expect([r.status, h(r, 'content-type'), h(r, 'cache-control')]).toEqual([200, 'text/css; charset=utf-8', 'no-cache']);
      expect(await r.text()).toContain('prefers-color-scheme');
    }
  });

  it('/<kind> redirects to the stable URL: ?lang, else Accept-Language, else uz; the redirect varies by language and is not cached by shared caches', async () => {
    for (const [path, headers, to] of [
      ['/privacy', {}, '/privacy/uz'], ['/terms', {}, '/terms/uz'],
      ['/privacy?lang=ar', {}, '/privacy/ar'], ['/terms?lang=kk', { 'accept-language': 'ru' }, '/terms/kk'],
      ['/privacy', { 'accept-language': 'tr-TR,tr;q=0.9,en;q=0.5' }, '/privacy/tr'], ['/terms?lang=zz', { 'accept-language': 'en' }, '/terms/en'],
    ] as const) {
      const r = await get(path, { headers, redirect: 'manual' });
      expect([r.status, h(r, 'location')], path).toEqual([302, to]);
      expect([h(r, 'vary'), h(r, 'cache-control')]).toEqual(['Accept-Language', 'private, no-cache']);
    }
  });

  it('an unknown language, kind, file or method is a 404 JSON; the old name of a page does not leak the file system', async () => {
    for (const p of ['/privacy/xx', '/terms/UZ', '/privacy/uz.html', '/privacy/..%2f..%2foutside', '/terms/%2e%2e%2f%2e%2e%2foutside', '/privacy/uz/extra', '/privacy/', '/legal/privacy', '/privacy/legal.css/x']) {
      const r = await get(p);
      expect([r.status, await r.json()], p).toEqual([404, { error: 'NOT_FOUND' }]);
    }
    for (const m of ['POST', 'PUT', 'DELETE']) expect((await get('/privacy/uz', { method: m })).status, m).toBe(404);
  });

  it('answers If-None-Match with 304 and HEAD without a body', async () => {
    const etag = h(await get('/privacy/en'), 'etag')!;
    const r304 = await get('/privacy/en', { headers: { 'if-none-match': etag } });
    expect([r304.status, await r304.text(), h(r304, 'etag')]).toEqual([304, '', etag]);
    expect((await get('/privacy/en', { headers: { 'if-none-match': '"other"' } })).status).toBe(200);
    const head = await get('/terms/en', { method: 'HEAD' });
    expect([head.status, await head.text(), h(head, 'content-type')]).toEqual([200, '', 'text/html; charset=utf-8']);
  });

  it('is off when LEGAL_DIST_DIR is unset, and a missing build answers 404 without crashing the API', async () => {
    for (const p of ['/privacy', '/privacy/uz', '/terms/en', '/privacy/legal.css']) expect((await get(p, {}, off)).status, p).toBe(404);
    for (const p of ['/privacy/uz', '/terms/legal.css']) expect((await get(p, {}, missing)).status, p).toBe(404);
    expect((await get('/privacy', { redirect: 'manual' }, missing)).status).toBe(302);
    expect((await get('/health', {}, missing)).status).toBe(200);
  });

  it('the JSON API keeps its strict headers next to the legal pages', async () => {
    const r = await get('/health');
    expect([h(r, 'x-frame-options'), h(r, 'content-security-policy')]).toEqual(['DENY', "default-src 'none'; frame-ancestors 'none'"]);
  });
});
