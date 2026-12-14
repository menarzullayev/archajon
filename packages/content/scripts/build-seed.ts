import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildSeedSql } from '../src/seed.ts';

const out = join(import.meta.dirname, '..', 'dist', 'seed-questions.sql');
mkdirSync(join(out, '..'), { recursive: true });
const sql = buildSeedSql(); // throws (non-zero exit) when any file fails schema validation
writeFileSync(out, sql);
console.log(`wrote ${out} (${sql.split('\n').filter((l) => l.startsWith('INSERT')).length} INSERTs)`);
