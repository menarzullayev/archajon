import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { parseKeyRing } from '@archajon/shared';
import { makeEnv, reset, type Env } from './helpers.ts';
import { pgSecrets, SECRETS_PER_DAY } from '../src/secrets.ts';

let env: Env;
const ring = parseKeyRing(JSON.stringify({ current: 1, keys: { 1: randomBytes(32).toString('base64') } }));
const PEPPER = 'p'.repeat(40);
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => {
  await reset(env);
  await env.admin`insert into core.groups(chat_id, title) values (-5001, 'A'), (-5002, 'B') on conflict do nothing`;
  await env.admin`delete from core.anon_secrets`;
});

describe('anonymous secrets', () => {
  it('stores only ciphertext and an author hash; reads back the text; never exposes the author', async () => {
    const s = pgSecrets(env.core, ring, PEPPER);
    const id = await s.create(-5001, 111, 'I never read the group rules');
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    const [row] = await env.admin`select body, body_enc, key_id, author_hash from core.anon_secrets where id = ${id!}`;
    expect(row).toMatchObject({ body: null, key_id: 1 });
    expect(Buffer.from(row!.body_enc as Buffer).toString('latin1')).not.toContain('group rules');
    expect(row!.author_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(await s.listOpen(-5001))).not.toContain(row!.author_hash as string);
    expect((await s.listOpen(-5001)).map((x) => x.body)).toEqual(['I never read the group rules']);
    expect(await s.listOpen(-5002)).toEqual([]);
  });

  it('the same person has a different hash in every chat, a different person a different hash', async () => {
    const s = pgSecrets(env.core, ring, PEPPER);
    await s.create(-5001, 111, 'one'); await s.create(-5002, 111, 'two'); await s.create(-5001, 222, 'three');
    const hashes = (await env.admin`select author_hash from core.anon_secrets`).map((r) => r.author_hash);
    expect(new Set(hashes).size).toBe(3);
    const other = pgSecrets(env.core, ring, 'q'.repeat(40));
    await other.create(-5001, 111, 'four');
    expect(new Set((await env.admin`select author_hash from core.anon_secrets`).map((r) => r.author_hash)).size).toBe(4);   // a different pepper breaks linkability
  });

  it('hidden and removed secrets are not listed; text moved to another row does not decrypt', async () => {
    const s = pgSecrets(env.core, ring, PEPPER);
    const a = await s.create(-5001, 111, 'keep'); const b = await s.create(-5001, 111, 'hide me');
    await env.admin`update core.anon_secrets set state = 'hidden' where id = ${b!}`;
    expect((await s.listOpen(-5001)).map((x) => x.id)).toEqual([a]);
    const [src] = await env.admin`select body_enc, key_id from core.anon_secrets where id = ${a!}`;
    await env.admin`update core.anon_secrets set body_enc = ${src!.body_enc}, key_id = ${src!.key_id}, state = 'open' where id = ${b!}`;
    await expect(s.listOpen(-5001)).rejects.toThrow();
  });

  it('10 per author per chat per day, even when the posts arrive at the same time; other chats and people are unaffected', async () => {
    const s = pgSecrets(env.core, ring, PEPPER);
    for (let round = 0; round < 6; round++) {   // several bursts: a missing lock only loses the race some of the time
      const results = await Promise.all(Array.from({ length: 60 }, (_, i) => s.create(-5001, 800 + round, `secret ${i}`)));
      expect(results.filter(Boolean), `round ${round}`).toHaveLength(SECRETS_PER_DAY);
      expect(results.filter((r) => r === null)).toHaveLength(60 - SECRETS_PER_DAY);
    }
    await s.create(-5001, 111, 'warm up');
    expect(await s.create(-5002, 111, 'other chat')).not.toBeNull();
    expect(await s.create(-5001, 222, 'other person')).not.toBeNull();
  });

  it('rejects bad lengths and a short pepper', async () => {
    const s = pgSecrets(env.core, ring, PEPPER);
    await expect(s.create(-5001, 1, 'no')).rejects.toThrow('length');
    await expect(s.create(-5001, 1, 'x'.repeat(301))).rejects.toThrow('length');
    expect(() => pgSecrets(env.core, ring, 'short')).toThrow('PEPPER');
  });
});
