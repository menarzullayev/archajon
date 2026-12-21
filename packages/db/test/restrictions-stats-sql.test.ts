import { resolve } from 'node:path';
import postgres from 'postgres';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { migrate } from '../src/migrate.js';

declare module 'vitest' {
  export interface ProvidedContext {
    migrateUrl: string;
  }
}

const base = inject('migrateUrl');
const admin = postgres(base, { max: 2, onnotice: () => {} });
afterAll(async () => { await admin.end(); });

async function migrated(name: string) {
  await admin.unsafe(`drop database if exists ${name}`);
  await admin.unsafe(`create database ${name} encoding 'UTF8' template template0 lc_collate 'C' lc_ctype 'C'`);
  const sql = postgres(base.replace(/\/archajon$/, `/${name}`), { max: 2, onnotice: () => {} });
  await migrate(sql, resolve(import.meta.dirname, '../migrations'));
  return sql;
}

// ARCHA.64 request, migration 0078
describe('0078 content restrictions and question stats', () => {
  it('a restriction stops applying the moment it is lifted; the row stays (nothing deleted)', async () => {
    const sql = await migrated('mig_rs_a');
    await sql`insert into core.countries(code, name_en) values ('UZ', 'Uzbekistan') on conflict do nothing`;
    await sql`insert into core.content_restrictions(target_kind, target_id, country_code) values ('design', 'd1', 'UZ')`;
    expect((await sql<{ r: boolean }[]>`select core.is_restricted('design', 'd1', 'UZ') as r`)[0]!.r).toBe(true);
    await sql`update core.content_restrictions set lifted_at = now() where target_id = 'd1'`;
    expect((await sql<{ r: boolean }[]>`select core.is_restricted('design', 'd1', 'UZ') as r`)[0]!.r).toBe(false);
    expect((await sql<{ n: number }[]>`select count(*)::int as n from core.content_restrictions`)[0]!.n).toBe(1);
    await sql.end();
  });

  it('a restriction in one country does not touch another, nor another kind with the same id (negative cases)', async () => {
    const sql = await migrated('mig_rs_b');
    await sql`insert into core.countries(code, name_en) values ('UZ', 'U'), ('KZ', 'K') on conflict do nothing`;
    await sql`insert into core.content_restrictions(target_kind, target_id, country_code) values ('topic', 'friends', 'UZ')`;
    expect((await sql<{ r: boolean }[]>`select core.is_restricted('topic', 'friends', 'KZ') as r`)[0]!.r).toBe(false);
    expect((await sql<{ r: boolean }[]>`select core.is_restricted('question', 'friends', 'UZ') as r`)[0]!.r).toBe(false);
    await sql.end();
  });

  it('each answered position adds one shown; a correct answer adds one correct; a wrong one does not', async () => {
    const sql = await migrated('mig_rs_c');
    await sql`insert into core.users(id, first_name) values (9500, 'O')`;
    const [{ id: tree } = { id: '' }] = await sql<{ id: string }[]>`insert into core.trees(owner_id, title, topic) values (9500, 'T', 'friends') returning id`;
    for (let x = 9600; x < 9610; x++) await sql`insert into core.questions(id, lang, topic, body, options) values (${x}, 'uz', 'friends', 'question text', '["a","b","c","d"]')`;
    for (let p = 1; p <= 10; p++) await sql`insert into core.tree_questions(tree_id, position, question_id, correct_option) values (${tree}, ${p}, ${9599 + p}, 0)`;
    await sql`select core.question_stats_record(${tree}::uuid, ${[0, 1, 0, 0, 0, 0, 0, 0, 0, 0]}::int[])`;
    const rows = await sql<{ question_id: number; shown: number; correct: number }[]>`select question_id, shown::int, correct::int from core.question_stats order by question_id`;
    expect(rows).toHaveLength(10);
    expect(rows[0]).toMatchObject({ shown: 1, correct: 1 });
    expect(rows[1]).toMatchObject({ shown: 1, correct: 0 });
    await sql.end();
  });
});
