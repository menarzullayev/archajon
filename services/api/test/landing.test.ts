// The landing page: GET / (language, placeholders, headers), its files under /l/, and the two small rules it shares with the bot (players above 1 000, countdown window).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { COUNTDOWN_MAX_DAYS, LANDING_CSP, PLAYERS_MIN_SHOWN, fill, groupThousands, landingDays } from '../src/routes/landing.ts';
import { makeEnv, type Env } from './helpers.ts';

const base = mkdtempSync(join(tmpdir(), 'archajon-landing-'));
const dist = join(base, 'dist');
const pageOf = (lang: string): string => `<!doctype html><html lang="${lang}"><title>T ${lang}</title><link rel="canonical" href="@@BASE@@/?lang=${lang}"><ul><li ${'@@PH@@'}><b>@@PLAYERS@@</b> players</li><li @@DH@@><b>@@DAYS@@</b> days</li></ul></html>`;
mkdirSync(join(dist, 'pages'), { recursive: true });
mkdirSync(join(dist, 'assets'), { recursive: true });
for (const l of ['uz', 'ru', 'en', 'kk', 'tg', 'tr', 'ar']) writeFileSync(join(dist, 'pages', `${l}.html`), pageOf(l));
writeFileSync(join(dist, 'assets', 'main-AbCdEf12.js'), 'console.log(1)');
writeFileSync(join(dist, 'og.jpg'), 'JPEGDATA');
writeFileSync(join(base, 'outside.txt'), 'TOP-SECRET');

let env: Env, off: Env, missing: Env;
beforeAll(async () => {
  env = await makeEnv({ LANDING_DIST_DIR: dist, PUBLIC_BASE_URL: 'https://example.test' });
  off = await makeEnv();
  missing = await makeEnv({ LANDING_DIST_DIR: join(base, 'nope') });
});
afterAll(async () => { await env.close(); await off.close(); await missing.close(); rmSync(base, { recursive: true, force: true }); });
const get = (path: string, init: RequestInit = {}, e: Env = env) => e.app.request(path, init);
const h = (r: Response, n: string) => r.headers.get(n);

describe('the numbers on the page follow the bot rules', () => {
  it('players: the same threshold as the bot, a no-break space between thousands', () => {
    expect(PLAYERS_MIN_SHOWN).toBe(1000);
    expect(groupThousands(12480)).toBe('12\u00a0480');
    expect(groupThousands(999)).toBe('999');
    expect(groupThousands(1_234_567)).toBe('1\u00a0234\u00a0567');
  });

  it('the chip shows above 1 000 only, never at exactly 1 000, never without a number', () => {
    const src = '<i @@PH@@><b>@@PLAYERS@@</b></i>';
    expect(fill(src, { base: '', players: 12480, days: null })).toBe('<i ><b>12\u00a0480</b></i>');
    expect(fill(src, { base: '', players: 1001, days: null })).toContain('1\u00a0001');
    expect(fill(src, { base: '', players: 1000, days: null })).toBe('<i hidden><b></b></i>');
    expect(fill(src, { base: '', players: 0, days: null })).toBe('<i hidden><b></b></i>');
    expect(fill(src, { base: '', players: null, days: null })).toBe('<i hidden><b></b></i>');
  });

  it('countdown: whole days to 1 January in Tashkent, shown from 45 days out up to 30 December', () => {
    const at = (iso: string): number => Date.parse(iso);
    expect(COUNTDOWN_MAX_DAYS).toBe(45);
    expect(landingDays(at('2026-12-18T05:00:00Z'))).toBe(14);   // 10:00 on 18 Dec in Tashkent
    expect(landingDays(at('2026-12-30T10:00:00Z'))).toBe(2);
    expect(landingDays(at('2026-12-31T10:00:00Z'))).toBeNull();   // hidden from 31 Dec
    expect(landingDays(at('2026-11-17T10:00:00Z'))).toBe(45);
    expect(landingDays(at('2026-11-16T10:00:00Z'))).toBeNull();
    expect(landingDays(at('2026-12-30T19:30:00Z'))).toBeNull();   // already 31 Dec 00:30 in Tashkent
    expect(landingDays(at('2027-01-05T10:00:00Z'))).toBeNull();
  });

  it('fill writes the days and the base address and hides the day chip outside the window', () => {
    const src = '<a href="@@BASE@@/x"></a><i @@DH@@>@@DAYS@@</i>';
    expect(fill(src, { base: 'https://b', players: null, days: 13 })).toBe('<a href="https://b/x"></a><i >13</i>');
    expect(fill(src, { base: 'https://b', players: null, days: null })).toBe('<a href="https://b/x"></a><i hidden></i>');
  });
});

describe('GET /', () => {
  it('answers in the language of ?lang= first, then of Accept-Language, else Uzbek', async () => {
    expect(await (await get('/?lang=ru')).text()).toContain('<html lang="ru">');
    expect(await (await get('/?lang=ru', { headers: { 'accept-language': 'en' } })).text()).toContain('<html lang="ru">');
    expect(await (await get('/', { headers: { 'accept-language': 'tr-TR,tr;q=0.9,en;q=0.5' } })).text()).toContain('<html lang="tr">');
    expect(await (await get('/', { headers: { 'accept-language': 'fr' } })).text()).toContain('<html lang="uz">');
    expect(await (await get('/?lang=xx')).text()).toContain('<html lang="uz">');
    expect(await (await get('/?lang=../../etc/passwd')).text()).toContain('<html lang="uz">');   // only the fixed language list reaches the disk
  });

  it('fills the placeholders: configured public address, no player chip while the database has no players, day chip per the date', async () => {
    const r = await get('/?lang=en');
    expect(r.status).toBe(200);
    const body = await r.text();
    expect(body).toContain('href="https://example.test/?lang=en"');
    expect(body).not.toContain('@@');
    expect(body).toContain('<li hidden><b></b> players</li>');
    expect(body).toMatch(/<li (hidden|)><b>(\d*)<\/b> days<\/li>/);
  });

  it('without PUBLIC_BASE_URL it falls back to the origin of the request', async () => {
    const e = await makeEnv({ LANDING_DIST_DIR: dist });
    try { expect(await (await e.app.request('http://landing.test/?lang=uz')).text()).toContain('href="http://landing.test/?lang=uz"'); } finally { await e.close(); }
  });

  it('is HTML under the strict landing CSP, not framed, revalidated every time, varies with the language', async () => {
    const r = await get('/');
    expect(h(r, 'content-type')).toBe('text/html; charset=utf-8');
    expect(h(r, 'content-security-policy')).toBe(LANDING_CSP);
    expect(LANDING_CSP).toContain("default-src 'none'");
    expect(LANDING_CSP).not.toContain('unsafe-inline');
    expect(LANDING_CSP).toContain("frame-ancestors 'none'");
    expect(h(r, 'x-frame-options')).toBe('DENY');
    expect(h(r, 'x-content-type-options')).toBe('nosniff');
    expect(h(r, 'cache-control')).toBe('no-cache');
    expect(h(r, 'vary')).toBe('Accept-Language');
    expect(h(r, 'content-language')).toBe('uz');
  });

  it('answers 304 to a matching ETag and HEAD without a body', async () => {
    const r = await get('/?lang=uz');
    const etag = h(r, 'etag')!;
    expect(etag).toMatch(/^"[A-Za-z0-9_-]{27}"$/);
    expect((await get('/?lang=uz', { headers: { 'if-none-match': etag } })).status).toBe(304);
    expect(h(await get('/?lang=ru'), 'etag')).not.toBe(etag);
    const head = await get('/?lang=uz', { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
  });

  it('is off (404) when LANDING_DIST_DIR is unset, and 404 JSON, not a crash, when the build is missing', async () => {
    expect((await get('/', {}, off)).status).toBe(404);
    const r = await get('/', {}, missing);
    expect(r.status).toBe(404);
    expect(await r.json()).toEqual({ error: 'NOT_FOUND' });
  });
});

describe('GET /l/*', () => {
  it('serves a hashed build file for a year, immutable, with its type and the CSP', async () => {
    const r = await get('/l/assets/main-AbCdEf12.js');
    expect(r.status).toBe(200);
    expect(h(r, 'content-type')).toBe('text/javascript; charset=utf-8');
    expect(h(r, 'cache-control')).toBe('public, max-age=31536000, immutable');
    expect(h(r, 'content-security-policy')).toBe(LANDING_CSP);
    expect(await r.text()).toBe('console.log(1)');
  });

  it('serves a plain file (the share card) for an hour and answers 304 to its ETag', async () => {
    const r = await get('/l/og.jpg');
    expect(h(r, 'content-type')).toBe('image/jpeg');
    expect(h(r, 'cache-control')).toBe('public, max-age=3600');
    expect((await get('/l/og.jpg', { headers: { 'if-none-match': h(r, 'etag')! } })).status).toBe(304);
  });

  it('never leaves the directory, never serves the page templates or hidden files, 404 for what is missing', async () => {
    for (const p of ['/l/../outside.txt', '/l/%2e%2e/outside.txt', '/l/assets/%2e%2e/%2e%2e/outside.txt', '/l/assets/..%5c..%5coutside.txt', '/l/pages/uz.html', '/l/pages/', '/l/.vite/manifest.json', '/l/', '/l/nope.js', '/l/%00', '/l/%E0%A4%A']) {
      const r = await get(p);
      expect(r.status, p).toBe(404);
      expect(await r.text(), p).not.toContain('TOP-SECRET');
    }
  });

  it('rejects other methods on the files', async () => {
    expect((await get('/l/og.jpg', { method: 'POST' })).status).toBe(404);
  });
});
