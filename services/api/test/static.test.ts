// Static Mini App under /app/ (MINIAPP_DIST_DIR): SPA fallback, cache rules, CSP for Telegram web, no path escape, off when unset.
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { APP_CSP } from '../src/routes/static.ts';
import { makeEnv, type Env } from './helpers.ts';

const base = mkdtempSync(join(tmpdir(), 'archajon-static-'));
const dist = join(base, 'dist');
const outside = join(base, 'outside');
mkdirSync(join(dist, 'assets'), { recursive: true });
mkdirSync(outside);
writeFileSync(join(dist, 'index.html'), '<!doctype html><title>Archajon</title><div id="root"></div>');
writeFileSync(join(dist, 'assets', 'index-Bx3k9QaZ.js'), 'console.log("app")');
writeFileSync(join(dist, 'assets', 'index-Bx3k9QaZ.css'), 'body{margin:0}');
writeFileSync(join(dist, 'assets', 'plain.js'), 'console.log("not hashed")');
writeFileSync(join(dist, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
writeFileSync(join(dist, 'data.bin'), 'x');
writeFileSync(join(outside, 'secret.txt'), 'TOP-SECRET');
symlinkSync(outside, join(dist, 'link'), 'junction');   // a link inside dist that points out of it (a junction needs no privilege on Windows)

let env: Env, off: Env;
beforeAll(async () => { env = await makeEnv({ MINIAPP_DIST_DIR: dist }); off = await makeEnv(); });
afterAll(async () => { await env.close(); await off.close(); });
const get = (path: string, init: RequestInit = {}) => env.app.request(path, init);
const h = (r: Response, n: string) => r.headers.get(n);

describe('/app/ static Mini App', () => {
  it('serves index.html at /app/ with no-cache, an ETag, the right type and nosniff', async () => {
    const r = await get('/app/');
    expect(r.status).toBe(200);
    expect(await r.text()).toContain('<div id="root">');
    expect([h(r, 'content-type'), h(r, 'cache-control'), h(r, 'x-content-type-options')]).toEqual(['text/html; charset=utf-8', 'no-cache', 'nosniff']);
    expect(h(r, 'etag')).toMatch(/^"[A-Za-z0-9_-]{27}"$/);
    expect(h(await get('/app/index.html'), 'cache-control')).toBe('no-cache');
  });

  it('hashed assets are cached for a year as immutable; other files are revalidated', async () => {
    const js = await get('/app/assets/index-Bx3k9QaZ.js');
    expect([js.status, h(js, 'content-type'), h(js, 'cache-control')]).toEqual([200, 'text/javascript; charset=utf-8', 'public, max-age=31536000, immutable']);
    expect(h(await get('/app/assets/index-Bx3k9QaZ.css'), 'content-type')).toBe('text/css; charset=utf-8');
    expect(h(await get('/app/assets/plain.js'), 'cache-control')).toBe('no-cache');   // no hash in the name: it may change under the same name
    expect(h(await get('/app/favicon.svg'), 'cache-control')).toBe('no-cache');
    expect(h(await get('/app/favicon.svg'), 'content-type')).toBe('image/svg+xml');
    expect(h(await get('/app/data.bin'), 'content-type')).toBe('application/octet-stream');
  });

  it('SPA fallback: a page route without extension returns index.html (no-cache); a missing file with an extension is a 404, never HTML', async () => {
    for (const p of ['/app/tree/123', '/app/settings/privacy', '/app/a/b/c']) {
      const r = await get(p);
      expect([r.status, h(r, 'cache-control'), (await r.text()).includes('<div id="root">')], p).toEqual([200, 'no-cache', true]);
    }
    for (const p of ['/app/assets/missing-AAAAAAAA.js', '/app/nope.png', '/app/assets/x.css']) {
      const r = await get(p);
      expect([r.status, await r.json()], p).toEqual([404, { error: 'NOT_FOUND' }]);
    }
  });

  it('CSP and framing: Telegram web may frame it, nobody else; scripts only from self and telegram.org; no x-frame-options', async () => {
    for (const p of ['/app/', '/app/assets/index-Bx3k9QaZ.js', '/app/tree/1']) {
      const r = await get(p);
      expect(h(r, 'content-security-policy'), p).toBe(APP_CSP);
      expect(h(r, 'x-frame-options'), p).toBeNull();
      expect(h(r, 'strict-transport-security'), p).toBeTruthy();
    }
    expect(APP_CSP).toContain('frame-ancestors https://web.telegram.org');
    expect(APP_CSP).toContain("script-src 'self' https://telegram.org");
    expect(APP_CSP).not.toMatch(/'unsafe-eval'|script-src[^;]*'unsafe-inline'/);
    expect(APP_CSP).toContain("object-src 'none'");
  });

  it('the JSON API keeps its strict headers (no framing at all) next to the Mini App', async () => {
    const r = await get('/health');
    expect([h(r, 'x-frame-options'), h(r, 'content-security-policy')]).toEqual(['DENY', "default-src 'none'; frame-ancestors 'none'"]);
    const nf = await get('/nothing-here');
    expect([nf.status, h(nf, 'x-frame-options')]).toEqual([404, 'DENY']);
  });

  it('answers If-None-Match with 304 and HEAD without a body', async () => {
    const first = await get('/app/');
    const etag = h(first, 'etag')!;
    const r304 = await get('/app/', { headers: { 'if-none-match': etag } });
    expect([r304.status, await r304.text(), h(r304, 'etag')]).toEqual([304, '', etag]);
    expect((await get('/app/', { headers: { 'if-none-match': '"other"' } })).status).toBe(200);
    const head = await get('/app/', { method: 'HEAD' });
    expect([head.status, await head.text(), h(head, 'content-type')]).toEqual([200, '', 'text/html; charset=utf-8']);
  });

  it('/app redirects to /app/; other methods are 404 JSON', async () => {
    const r = await get('/app');
    expect([r.status, h(r, 'location')]).toEqual([308, '/app/']);
    for (const m of ['POST', 'PUT', 'DELETE', 'PATCH']) expect((await get('/app/', { method: m })).status, m).toBe(404);
  });

  it('cannot leave the directory: dot segments, encoded dots, backslashes, NUL and symlinks', async () => {
    const attempts = ['/app/../outside/secret.txt', '/app/%2e%2e/outside/secret.txt', '/app/..%2foutside%2fsecret.txt', '/app/%2e%2e%2foutside%2fsecret.txt', '/app/..%5coutside%5csecret.txt', '/app/a%00.txt', '/app/%ZZ', '/app/assets/../../outside/secret.txt'];
    attempts.push('/app/link/secret.txt');
    for (const p of attempts) {
      const r = await get(p);
      const text = await r.text();
      expect(text, p).not.toContain('TOP-SECRET');
      expect(r.status, p).not.toBe(200);
    }
  });

  it('is off when MINIAPP_DIST_DIR is unset: /app/ is the JSON 404 like any unknown path', async () => {
    const r = await off.app.request('/app/');
    expect([r.status, await r.json(), h(r, 'x-frame-options')]).toEqual([404, { error: 'NOT_FOUND' }, 'DENY']);
    expect((await off.app.request('/app')).status).toBe(404);
  });

  it('a missing dist directory does not crash the API: every /app/ request is a 404 and /health still works', async () => {
    const broken = await makeEnv({ MINIAPP_DIST_DIR: join(base, 'does-not-exist') });
    expect((await broken.app.request('/app/')).status).toBe(404);
    expect((await broken.app.request('/app/tree/1')).status).toBe(404);
    expect((await broken.app.request('/health')).status).toBe(200);
    await broken.close();
  });
});

describe('/admin/ static admin app (ADMIN_DIST_DIR)', () => {
  it('serves the admin dist under /admin/ with the same rules, independent of the Mini App directory', async () => {
    const adminDist = join(base, 'admin-dist');
    mkdirSync(join(adminDist, 'assets'), { recursive: true });
    writeFileSync(join(adminDist, 'index.html'), '<!doctype html><title>Admin</title><div id="admin-root"></div>');
    writeFileSync(join(adminDist, 'assets', 'index-Zk3Q9xAb.js'), 'console.log("admin")');
    const both = await makeEnv({ MINIAPP_DIST_DIR: dist, ADMIN_DIST_DIR: adminDist });
    const adminOnly = await makeEnv({ ADMIN_DIST_DIR: adminDist });
    try {
      const page = await both.app.request('/admin/');
      expect(page.status).toBe(200);
      expect(await page.text()).toContain('admin-root');
      expect(h(page, 'cache-control')).toBe('no-cache');
      expect(h(page, 'content-security-policy')).toBe(APP_CSP);
      expect(h(await both.app.request('/admin/assets/index-Zk3Q9xAb.js'), 'cache-control')).toBe('public, max-age=31536000, immutable');
      expect(await (await both.app.request('/admin/settings/users')).text()).toContain('admin-root');   // SPA fallback
      expect((await both.app.request('/admin/assets/missing.js')).status).toBe(404);
      expect(await (await both.app.request('/app/')).text()).toContain('<div id="root">');   // the Mini App is untouched
      const redirect = await both.app.request('/admin');
      expect([redirect.status, h(redirect, 'location')]).toEqual([308, '/admin/']);
      expect((await adminOnly.app.request('/app/')).status).toBe(404);   // each mount is independent
      expect((await off.app.request('/admin/')).status).toBe(404);   // off when ADMIN_DIST_DIR is unset
    } finally { await both.close(); await adminOnly.close(); }
  });
});

