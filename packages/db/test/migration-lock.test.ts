import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Applied migrations are immutable (prod's schema_migrations holds their checksums). migrations.lock.json holds the sha256 of every
// migration file as it was when it was committed. A changed locked file fails here, before a deploy hits ChecksumMismatch.
// New migrations: add their line to the lock in the same PR (a new file is allowed; a changed one is not).
const DIR = resolve(import.meta.dirname, '../migrations');
const lock = JSON.parse(readFileSync(resolve(import.meta.dirname, '../migrations.lock.json'), 'utf8')) as Record<string, string>;

describe('migration files are immutable once committed', () => {
  for (const [file, sha] of Object.entries(lock)) {
    it(`${file} is unchanged`, () => {
      expect(existsSync(resolve(DIR, file)), `${file} was removed`).toBe(true);
      const now = createHash('sha256').update(readFileSync(resolve(DIR, file), 'utf8')).digest('hex');
      expect(now, `${file} changed after it was committed`).toBe(sha);
    });
  }
});
