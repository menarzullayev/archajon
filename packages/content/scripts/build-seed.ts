import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LANGS, type Lang } from '../src/schema.ts';
import { buildSeedSql } from '../src/seed.ts';

// `--langs kk,tg` writes only those languages (dist/seed-questions.kk-tg.sql): what a database that already has uz/ru/en needs. No flag = all languages.
const flag = process.argv.indexOf('--langs');
const langs = flag < 0 ? [...LANGS] : (process.argv[flag + 1] ?? '').split(',').filter(Boolean);
const bad = langs.filter((l) => !(LANGS as readonly string[]).includes(l));
if (langs.length === 0 || bad.length > 0) { console.error(`--langs needs a comma list of ${LANGS.join(',')}${bad.length ? `, got ${bad.join(',')}` : ''}`); process.exit(2); }
const out = join(import.meta.dirname, '..', 'dist', flag < 0 ? 'seed-questions.sql' : `seed-questions.${langs.join('-')}.sql`);
mkdirSync(join(out, '..'), { recursive: true });
const sql = buildSeedSql(undefined, langs as Lang[]); // throws (non-zero exit) when any file fails schema validation
writeFileSync(out, sql);
console.log(`wrote ${out} (${sql.split('\n').filter((l) => l.startsWith('INSERT')).length} INSERTs)`);
