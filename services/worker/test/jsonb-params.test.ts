// Found at the first real deploy: the worker passed JSON.stringify(...) to `$n::jsonb` through postgres.js `unsafe`. postgres.js encodes a string
// for a jsonb-typed parameter AGAIN as a JSON string, so ledger.set_rates() saw a string (AJ_BAD_RATES) and notification payloads were strings.
// The fake maintenance ports of the other tests cannot see this, so this file talks to a real PostgreSQL.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, describe, expect, it } from 'vitest';
import { inject } from './inject.js';

const sql = postgres(inject('jobsUrl'), { max: 2 });
afterAll(() => sql.end());
const type = async (stmt: string, v: string) => (await sql.unsafe(stmt, [v]))[0]!['t'] as string;

describe('jsonb parameters through postgres.js unsafe()', () => {
  it('documents the pitfall: a jsonb-typed parameter turns a JSON text into a JSON string', async () => {
    expect(await type('select jsonb_typeof($1::jsonb) as t', '{"a":1}')).toBe('string');
  });
  it('$n::text::jsonb keeps the object', async () => {
    expect(await type('select jsonb_typeof($1::text::jsonb) as t', '{"a":1}')).toBe('object');
  });
  it('no worker source passes a parameter to a bare ::jsonb cast', () => {
    const dir = join(import.meta.dirname, '../src');
    const bad = readdirSync(dir).filter((f) => f.endsWith('.ts')).flatMap((f) =>
      readFileSync(join(dir, f), 'utf8').split('\n').map((l, i) => ({ f, i: i + 1, l })).filter(({ l }) => /\$\d+::jsonb/.test(l)).map(({ f, i }) => `${f}:${i}`));
    expect(bad).toEqual([]);
  });
});
