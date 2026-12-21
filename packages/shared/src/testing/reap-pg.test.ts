import { mkdirSync, mkdtempSync, existsSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { reapStaleTestPg } from './reap-pg.js';

// Isolated base so we never touch real leaked dirs during the test.
const base = mkdtempSync(join(tmpdir(), 'reap-test-'));
afterAll(() => {
  try {
    rmSync(base, { recursive: true, force: true });
  } catch {
    /* best-effort */
  }
});

test('removes a stale archajon pg datadir but keeps a fresh one', () => {
  const stale = join(base, 'archajon-pg-STALE');
  mkdirSync(stale);
  // No postmaster.pid → nothing to kill; just gets removed. Age it past the threshold.
  const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
  utimesSync(stale, old, old);

  const fresh = join(base, 'archajon-pg-FRESH');
  mkdirSync(fresh);

  // An unrelated dir must be left alone even when old.
  const other = join(base, 'something-else');
  mkdirSync(other);
  utimesSync(other, old, old);

  reapStaleTestPg(60 * 60 * 1000, base);

  expect(existsSync(stale)).toBe(false); // old archajon pg dir → reaped
  expect(existsSync(fresh)).toBe(true); // fresh → kept (could be a concurrent run)
  expect(existsSync(other)).toBe(true); // non-matching → untouched
});

test('does not throw when base dir is missing', () => {
  expect(() => reapStaleTestPg(0, join(base, 'no-such-dir'))).not.toThrow();
});
