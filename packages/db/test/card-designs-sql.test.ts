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

// decision 82 (migration 0057): card_designs is one more job kind; every kind that existed before still behaves as before
const KINDS_BEFORE = ['ai_image', 'ai_video', 'greeting_video', 'poem', 'card_image', 'card_video', 'card_wish', 'card_fonts', 'card_preview', 'card_portrait'];

describe('0057 card_designs job kind', () => {
  it('the kind check lists the old kinds and card_designs, and nothing else', async () => {
    const sql = await migrated('mig_card_designs');
    const [row] = await sql<{ def: string }[]>`select pg_get_constraintdef(c.oid) as def from pg_constraint c where c.conname = 'jobs_kind_check'`;
    for (const k of [...KINDS_BEFORE, 'card_designs']) expect(row!.def).toContain(`'${k}'`);
    // 0097 (idea 2+3) adds result_picture after this migration
    expect(row!.def.match(/'[a-z_]+'/g)!.length).toBe(KINDS_BEFORE.length + 2);
    await sql.end();
  }, 120_000);

  it('enqueue accepts card_designs with no params, and refuses any param', async () => {
    const sql = await migrated('mig_card_designs_enq');
    await sql`insert into core.users(id) values (4242) on conflict do nothing`.catch(() => {});
    const [ok] = await sql<{ job_id: string; created: boolean }[]>`select * from jobs.enqueue(4242, 'card_designs', '{}'::jsonb, 'designs-key-0001')`;
    expect(ok!.created).toBe(true);
    const [again] = await sql<{ job_id: string; created: boolean }[]>`select * from jobs.enqueue(4242, 'card_designs', '{}'::jsonb, 'designs-key-0001')`;
    expect(again!.job_id).toBe(ok!.job_id);
    expect(again!.created).toBe(false);
    await expect(sql`select * from jobs.enqueue(4242, 'card_designs', '{"name":"Aziza"}'::jsonb, 'designs-key-0002')`).rejects.toThrow(/unknown param name/);
    await sql.end();
  }, 120_000);

  it('the older kinds keep their rules: card_fonts still needs a name, a design and a language', async () => {
    const sql = await migrated('mig_card_designs_old');
    await sql`insert into core.users(id) values (4243) on conflict do nothing`.catch(() => {});
    const [fonts] = await sql<{ created: boolean }[]>`select * from jobs.enqueue(4243, 'card_fonts', '{"name":"Aziza","design":"night","language":"uz"}'::jsonb, 'fonts-key-0001')`;
    expect(fonts!.created).toBe(true);
    await expect(sql`select * from jobs.enqueue(4243, 'card_fonts', '{"design":"night","language":"uz"}'::jsonb, 'fonts-key-0002')`).rejects.toThrow(/AJ_BAD_JOB: name/);
    await expect(sql`select * from jobs.enqueue(4243, 'nope_kind', '{}'::jsonb, 'bad-key-0001')`).rejects.toThrow(/AJ_BAD_JOB: kind/);
    await sql.end();
  }, 120_000);
});
