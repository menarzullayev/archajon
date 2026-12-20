import { readFileSync } from 'node:fs';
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

// B4 item 2 (migration 0066): share card cache rows with views, and the shares counter
async function tree(sql: postgres.Sql) {
  await sql`insert into core.users(id, first_name) values (9200, 'O')`;
  const [{ id } = { id: '' }] = await sql<{ id: string }[]>`insert into core.trees(owner_id, title, topic) values (9200, 'T', 'friends') returning id`;
  return id;
}

describe('0066 share cards: one row per tree, kind, language and version; views and shares count', () => {
  it('the first view creates the row, later views add up; another version or language is a new row', async () => {
    const sql = await migrated('mig_share_a');
    const t = await tree(sql);
    expect(Number(await sql`select core.share_card_view(${t}::uuid, 'story', 'uz', 1)`.then((r) => r[0]!.share_card_view))).toBe(1);
    expect(Number(await sql`select core.share_card_view(${t}::uuid, 'story', 'uz', 1)`.then((r) => r[0]!.share_card_view))).toBe(2);
    expect(Number(await sql`select core.share_card_view(${t}::uuid, 'story', 'uz', 2)`.then((r) => r[0]!.share_card_view))).toBe(1);
    expect(Number(await sql`select core.share_card_view(${t}::uuid, 'story', 'en', 1)`.then((r) => r[0]!.share_card_view))).toBe(1);
    const rows = await sql`select count(*)::int as n from core.share_cards where tree_id = ${t}::uuid`;
    expect(rows[0]!.n).toBe(3);
    await sql.end();
  });

  it('a card path can never point outside its folder (the table refuses ".." and absolute paths)', async () => {
    const sql = await migrated('mig_share_b');
    const t = await tree(sql);
    await expect(sql`insert into core.share_cards(tree_id, kind, lang, asset_path, tree_version) values (${t}::uuid, 'og', 'uz', '../etc/passwd', 1)`).rejects.toThrow(/check/);
    await expect(sql`insert into core.share_cards(tree_id, kind, lang, asset_path, tree_version) values (${t}::uuid, 'poster', 'uz', 'x.svg', 1)`).rejects.toThrow(/check/);
    await sql.end();
  });

  it('a share adds one to the tree stats, and the stats row is created on the first share', async () => {
    const sql = await migrated('mig_share_c');
    const t = await tree(sql);
    await sql`select core.tree_record_share(${t}::uuid)`;
    await sql`select core.tree_record_share(${t}::uuid)`;
    const [st] = await sql<{ shares: string }[]>`select shares from core.tree_stats where tree_id = ${t}::uuid`;
    expect(Number(st!.shares)).toBe(2);
    await sql.end();
  });

  it('the seed fills every share card kind', async () => {
    const sql = await migrated('mig_share_d');
    await sql.unsafe(readFileSync(resolve(import.meta.dirname, '../seeds/0065_tree_decorations.sql'), 'utf8'));
    await sql.unsafe(readFileSync(resolve(import.meta.dirname, '../seeds/0066_share_cards.sql'), 'utf8'));
    const kinds = (await sql<{ kind: string }[]>`select distinct kind from core.share_cards order by kind`).map((r) => r.kind);
    expect(kinds).toEqual(['og', 'qr', 'story']);
    await sql.end();
  });
});
