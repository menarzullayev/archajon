import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Sql } from 'postgres';

export interface MigrationResult {
  applied: string[];
  skipped: string[];
}

export class ChecksumMismatch extends Error {
  constructor(public version: string) {
    super(`migration ${version} was changed after it was applied`);
  }
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/** Applies `NNNN_name.sql` files in order, each in its own transaction, and records them in public.schema_migrations.
 *  A changed already-applied file is an error (migrations are immutable). Concurrent runners serialize on an advisory lock. */
export async function migrate(sql: Sql, dir: string): Promise<MigrationResult> {
  const files = readdirSync(dir).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort();
  const applied: string[] = [];
  const skipped: string[] = [];
  // bootstrap under the same lock: concurrent first runs would otherwise race inside the catalog
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('archajon:migrate'))`;
    await tx`create table if not exists public.schema_migrations (
      version text primary key, checksum text not null, applied_at timestamptz not null default now())`;
  });
  for (const file of files) {
    const version = file.replace(/\.sql$/, '');
    const body = readFileSync(join(dir, file), 'utf8');
    const checksum = sha256(body);
    await sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtext('archajon:migrate'))`;
      const rows = await tx<{ checksum: string }[]>`select checksum from public.schema_migrations where version = ${version}`;
      const row = rows[0];
      if (row) {
        if (row.checksum !== checksum) throw new ChecksumMismatch(version);
        skipped.push(version);
        return;
      }
      await tx.unsafe(body);
      await tx`insert into public.schema_migrations(version, checksum) values (${version}, ${checksum})`;
      applied.push(version);
    });
  }
  return { applied, skipped };
}
