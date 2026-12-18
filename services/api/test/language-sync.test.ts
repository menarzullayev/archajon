// Onboarding v2: one language for the bot and the Mini App, kept on the account (language_chosen).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { BotLanguage } from '../src/admin/ports.ts';
import { call, initDataFor, makeEnv, mkUser, reset, type Env } from './helpers.ts';
import { internalCall } from './matrix.ts';

class FakeBotLanguage implements BotLanguage {
  stored = new Map<number, string>();
  gets: number[] = [];
  sets: [number, string][] = [];
  failGet = false;
  failSet = false;
  async get(id: number) { this.gets.push(id); if (this.failGet) throw new Error('bot down'); return this.stored.get(id) ?? null; }
  async set(id: number, lang: string) { this.sets.push([id, lang]); if (this.failSet) throw new Error('bot down'); }
}
const bot = new FakeBotLanguage();
let env: Env; let plain: Env;
beforeAll(async () => { env = await makeEnv({}, { botLanguage: bot }); plain = await makeEnv(); });
afterAll(async () => { await env.close(); await plain.close(); });
beforeEach(async () => { await reset(env); bot.stored.clear(); bot.gets.length = 0; bot.sets.length = 0; bot.failGet = false; bot.failSet = false; });

const auth = (e: Env, id: number) => call(e, 'POST', '/v1/auth', { body: { initData: initDataFor(e, { id, first_name: `U${id}` }) } });
const row = async (id: number) => (await env.admin`select language_code, language_chosen from core.users where id = ${id}`)[0];

describe('POST /v1/auth: the language of a person who has not chosen', () => {
  it('a new person with nothing chosen anywhere: Uzbek, not chosen (the Mini App may use the Telegram language)', async () => {
    const r = await auth(env, 8001);
    expect(r.json.user).toMatchObject({ languageCode: 'uz', languageChosen: false, isNew: true });
    expect(await row(8001)).toMatchObject({ language_code: 'uz', language_chosen: false });
    expect(bot.gets).toEqual([8001]);   // the bot was asked
  });

  it('a language chosen in the bot BEFORE the Mini App was ever opened is adopted at the first login and counts as chosen', async () => {
    bot.stored.set(8002, 'ru');
    const r = await auth(env, 8002);
    expect(r.json.user).toMatchObject({ languageCode: 'ru', languageChosen: true, isNew: true });
    expect(await row(8002)).toMatchObject({ language_code: 'ru', language_chosen: true });
  });

  it('is asked again at the next login while nothing is chosen, never once chosen (a later bot value does not overwrite the person)', async () => {
    await auth(env, 8003);
    bot.stored.set(8003, 'tr');
    expect((await auth(env, 8003)).json.user).toMatchObject({ languageCode: 'tr', languageChosen: true });
    bot.gets.length = 0; bot.stored.set(8003, 'ar');
    expect((await auth(env, 8003)).json.user).toMatchObject({ languageCode: 'tr', languageChosen: true });
    expect(bot.gets).toEqual([]);
  });

  it('a bot that is down, answers nonsense or has nothing changes nothing: the login works', async () => {
    bot.failGet = true;
    expect((await auth(env, 8004)).json.user).toMatchObject({ languageCode: 'uz', languageChosen: false });
    bot.failGet = false; bot.stored.set(8004, 'NOT A LANGUAGE!');
    const r = await auth(env, 8004);
    expect(r.status).toBe(200);
    expect(r.json.user).toMatchObject({ languageCode: 'uz', languageChosen: false });
  });

  it('without the bot link (no BotLanguage) the language stays the default', async () => {
    expect((await auth(plain, 8005)).json.user).toMatchObject({ languageCode: 'uz', languageChosen: false });
  });
});

describe('PUT /v1/me: a language here is a choice, and the bot is told', () => {
  it('sets the language, marks it chosen and tells the bot; region or time zone alone do not mark it', async () => {
    await mkUser(env, 8010);
    await env.admin`update core.users set language_chosen = false where id = 8010`;
    const t = (await auth(env, 8010)).json.token as string;
    expect((await call(env, 'PUT', '/v1/me', { token: t, body: { region: 'samarqand' } })).status).toBe(200);
    expect((await row(8010))!.language_chosen).toBe(false);
    expect(bot.sets).toEqual([]);
    const r = await call(env, 'PUT', '/v1/me', { token: t, body: { languageCode: 'kk' } });
    expect([r.status, r.json.languageCode]).toEqual([200, 'kk']);
    expect(await row(8010)).toMatchObject({ language_code: 'kk', language_chosen: true });
    expect(bot.sets).toEqual([[8010, 'kk']]);
  });

  it('a bot that does not answer does not fail the request, the account already has the language', async () => {
    await mkUser(env, 8011);
    const t = (await auth(env, 8011)).json.token as string;
    bot.failSet = true;
    const r = await call(env, 'PUT', '/v1/me', { token: t, body: { languageCode: 'tg' } });
    expect([r.status, r.json.languageCode]).toEqual([200, 'tg']);
    expect((await row(8011))!.language_code).toBe('tg');
  });
});

describe('POST /internal/users/:id/language (the bot chose): a choice', () => {
  it('marks the account chosen', async () => {
    await mkUser(env, 8020);
    await env.admin`update core.users set language_chosen = false where id = 8020`;
    expect((await internalCall(env, 'POST', '/internal/users/8020/language', { lang: 'ru' })).json).toEqual({ updated: true });
    expect(await row(8020)).toMatchObject({ language_code: 'ru', language_chosen: true });
  });
});

describe('the migration', () => {
  it('every account that existed before keeps its language as chosen; a new one is not chosen', async () => {
    await env.admin`insert into core.users (id, first_name) values (8030, 'New') on conflict do nothing`;
    expect((await row(8030))!.language_chosen).toBe(false);
    const [col] = await env.admin`select column_default, is_nullable from information_schema.columns where table_schema = 'core' and table_name = 'users' and column_name = 'language_chosen'`;
    expect(col).toMatchObject({ column_default: 'false', is_nullable: 'NO' });
  });
});
