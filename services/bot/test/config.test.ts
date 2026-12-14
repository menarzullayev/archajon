import { describe, expect, it } from 'vitest';
import { loadEnv } from '../src/config.js';

const ok = {
  PUBLIC_BASE_URL: 'https://example.test', BOT_TOKEN: '123456:abcdefghijklmnopqrstuvwxyz012345', BOT_USERNAME: 'archajon_test_bot',
  WEBHOOK_SECRET: 'w'.repeat(20), WEBHOOK_PATH_SECRET: 'p'.repeat(20), DATABASE_URL_BOT: 'postgres://u:pw@h/db', INTERNAL_HMAC_KEY: 'k'.repeat(32),
};

describe('start-up configuration', () => {
  it('a complete environment loads with safe defaults (webhook registration is off)', () => {
    const c = loadEnv(ok);
    expect(c.SET_WEBHOOK_ON_START).toBe('0');
    expect(c.PORT_BOT).toBe(8032);
    expect(c.FIELD_KEYS).toBeUndefined();
  });
  it.each([
    ['BOT_TOKEN'], ['WEBHOOK_SECRET'], ['WEBHOOK_PATH_SECRET'], ['INTERNAL_HMAC_KEY'], ['DATABASE_URL_BOT'], ['PUBLIC_BASE_URL'], ['BOT_USERNAME'],
  ])('missing %s refuses to start and names only the variable', (name) => {
    const env: Record<string, string> = { ...ok }; delete env[name];
    expect(() => loadEnv(env)).toThrow(new RegExp(name));
  });
  it('weak secrets are refused and the error never contains a secret value', () => {
    const env = { ...ok, INTERNAL_HMAC_KEY: 'short-secret-value', WEBHOOK_PATH_SECRET: 'has spaces and /slashes' };
    let msg = '';
    try { loadEnv(env); } catch (e) { msg = (e as Error).message; }
    expect(msg).toMatch(/INTERNAL_HMAC_KEY/);
    expect(msg).toMatch(/WEBHOOK_PATH_SECRET/);
    expect(msg).not.toContain('short-secret-value');
    expect(msg).not.toContain('has spaces');
  });
  it('PUBLIC_BASE_URL must be https without a trailing slash; SET_WEBHOOK_ON_START only accepts 0 or 1', () => {
    expect(() => loadEnv({ ...ok, PUBLIC_BASE_URL: 'http://example.test' })).toThrow();
    expect(() => loadEnv({ ...ok, PUBLIC_BASE_URL: 'https://example.test/' })).toThrow();
    expect(() => loadEnv({ ...ok, SET_WEBHOOK_ON_START: 'yes' })).toThrow();
    expect(loadEnv({ ...ok, SET_WEBHOOK_ON_START: '1' }).SET_WEBHOOK_ON_START).toBe('1');
  });
});
