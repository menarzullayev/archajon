import { describe, expect, it } from 'vitest';
import { COST_MICRO_USD, costFor } from '../src/costs.js';
import { loadEnv, toConfig } from '../src/config.js';

const base = { DATABASE_URL_JOBS: 'postgres://u:p@h/db', MEDIA_DIR: 'media' };

describe('environment', () => {
  it('needs only the jobs database and the media folder; everything else has a safe default', () => {
    const e = loadEnv(base);
    expect([e.PORT_WORKER, e.WORKER_CONCURRENCY, e.WORKER_LOCK_SECONDS, e.WORKER_POLL_MS, e.WORKER_BACKOFF_BASE_SECONDS, e.LLM_PROVIDER, e.CLAMD_PORT, e.LEDGER_URL]).toEqual([8033, 2, 600, 1000, 30, 'openai', 3310, 'http://127.0.0.1:8031']);
    expect(e.BOT_TOKEN).toBeUndefined();
    expect(e.OWNER_CHAT_ID).toBeUndefined();
  });
  it('a missing or malformed variable stops the start and the error names variables, never values', () => {
    expect(() => loadEnv({})).toThrow('DATABASE_URL_JOBS');
    expect(() => loadEnv({ ...base, INTERNAL_HMAC_KEY: 'too-short-secret-value' })).toThrow('invalid env: INTERNAL_HMAC_KEY');
    expect(() => loadEnv({ ...base, INTERNAL_HMAC_KEY: 'too-short-secret-value' })).not.toThrow(/too-short/);
    expect(() => loadEnv({ ...base, BOT_TOKEN: 'short' })).toThrow('BOT_TOKEN');
    expect(() => loadEnv({ ...base, OWNER_CHAT_ID: '-5' })).toThrow('OWNER_CHAT_ID');
    expect(() => loadEnv({ ...base, OWNER_CHAT_ID: 'abc' })).toThrow('OWNER_CHAT_ID');
    expect(() => loadEnv({ ...base, WORKER_CONCURRENCY: '0' })).toThrow('WORKER_CONCURRENCY');
    expect(() => loadEnv({ ...base, WORKER_CONCURRENCY: '99' })).toThrow('WORKER_CONCURRENCY');
    expect(() => loadEnv({ ...base, WORKER_LOCK_SECONDS: '5' })).toThrow('WORKER_LOCK_SECONDS');
    expect(() => loadEnv({ ...base, LLM_PROVIDER: 'claude' })).toThrow('LLM_PROVIDER');
    expect(() => loadEnv({ ...base, LEDGER_URL: 'not a url' })).toThrow('LEDGER_URL');
    expect(() => loadEnv({ ...base, CLAMD_PORT: '70000' })).toThrow('CLAMD_PORT');
  });
  it('accepts the owner address as a number and the ledger key of 32+ characters', () => {
    const e = loadEnv({ ...base, OWNER_CHAT_ID: '123456789', INTERNAL_HMAC_KEY: 'k'.repeat(32), BOT_TOKEN: '123456:abcdefghij' });
    expect([e.OWNER_CHAT_ID, e.INTERNAL_HMAC_KEY?.length]).toEqual([123456789, 32]);
  });
  it('toConfig keeps one maintenance URL per configured schema and nothing for the others; every worker gets its own id', () => {
    const e = loadEnv({ ...base, DATABASE_URL_CORE: 'postgres://c', DATABASE_URL_LEDGER: 'postgres://l' });
    const c = toConfig(e);
    expect(c.maintenanceUrls).toEqual({ core: 'postgres://c', ledger: 'postgres://l' });
    expect(c.databaseUrl).toBe(base.DATABASE_URL_JOBS);
    expect(c.inputMaxAgeMs).toBe(24 * 3600_000);
    expect(toConfig(e).workerId).not.toBe(c.workerId);
  });
});

describe('job costs', () => {
  it('every job kind has a cost and the runner reads it from the table', () => {
    expect(Object.keys(COST_MICRO_USD).sort()).toEqual(['ai_image', 'ai_video', 'card_designs', 'card_fonts', 'card_image', 'card_portrait', 'card_preview', 'card_video', 'card_wish', 'greeting_video', 'poem', 'result_picture']);
    for (const k of Object.keys(COST_MICRO_USD) as (keyof typeof COST_MICRO_USD)[]) expect(costFor(k)).toBe(COST_MICRO_USD[k]);
    expect(costFor('ai_video')).toBeGreaterThan(costFor('ai_image'));
  });
});
