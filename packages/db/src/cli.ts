import { resolve } from 'node:path';
import postgres from 'postgres';
import { migrate } from './migrate.js';

const url = process.env.DATABASE_URL_MIGRATE;
if (!url) throw new Error('DATABASE_URL_MIGRATE is required (a superuser/owner connection string)');
const sql = postgres(url, { max: 1, onnotice: () => {} });
try {
  const r = await migrate(sql, resolve(import.meta.dirname, '../migrations'));
  console.log(`applied: ${r.applied.length ? r.applied.join(', ') : '(none)'}; already applied: ${r.skipped.length}`);
} finally {
  await sql.end();
}
