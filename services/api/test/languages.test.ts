// kk, tg, tr, ar: every language list of the API accepts the product's seven languages (the DB regex already allowed any 2-3 letters).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LANGS } from '@archajon/shared';
import { LANGS as API_LANGS } from '../src/domain.ts';
import { call, makeAdminEnv, mkUser, reset, seedQuestions, seedStaff, type AdminRoleName, type Env } from './helpers.ts';

let env: Env; let staff: Record<AdminRoleName, string>;
beforeAll(async () => { ({ env } = await makeAdminEnv()); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); await env.admin`truncate core.admin_broadcasts, core.notifications, core.content_reports, core.admin_users, core.admin_pending, core.audit_log cascade`; staff = await seedStaff(env); });

describe('Kazakh and Tajik', () => {
  it('the API list is the shared list of seven', () => { expect([...API_LANGS]).toEqual(['uz', 'ru', 'en', 'kk', 'tg', 'tr', 'ar']); expect([...API_LANGS]).toEqual([...LANGS]); });

  it('PUT /v1/me stores kk, tg, tr and ar; another language is still 400', async () => {
    const t = await mkUser(env, 1);
    for (const l of ['kk', 'tg', 'tr', 'ar']) expect((await call(env, 'PUT', '/v1/me', { token: t, body: { languageCode: l } })).json).toMatchObject({ languageCode: l });
    expect((await call(env, 'PUT', '/v1/me', { token: t, body: { languageCode: 'de' } })).status).toBe(400);
    expect((await env.admin`select language_code from core.users where id = 1`)[0]!.language_code).toBe('ar');
  });

  it('GET /v1/questions serves the kk bank, and the person\'s own language when no lang is asked', async () => {
    const t = await mkUser(env, 1);
    await seedQuestions(env, 12, 'friends', 'kk');
    const r = await call(env, 'GET', '/v1/questions?topic=friends&lang=kk&limit=50', { token: t });
    expect([r.status, r.json.questions.length]).toEqual([200, 12]);
    await call(env, 'PUT', '/v1/me', { token: t, body: { languageCode: 'kk' } });
    expect((await call(env, 'GET', '/v1/questions?topic=friends&limit=50', { token: t })).json.questions).toHaveLength(12);
    expect((await call(env, 'GET', '/v1/questions?topic=friends&lang=tg', { token: t })).json.questions).toHaveLength(0);
  });

  it('a content report in tg is stored with its language (core.languages knows it)', async () => {
    const t = await mkUser(env, 1);
    await seedQuestions(env, 3, 'friends', 'tg');
    const q = (await env.admin`select id from core.questions where lang = 'tg' limit 1`)[0]!.id;
    const r = await call(env, 'POST', '/v1/content-reports', { token: t, body: { targetKind: 'question', questionId: q, lang: 'tg', reason: 'typo' } });
    expect(r.status).toBe(201);
    expect((await env.admin`select lang from core.content_reports`)[0]!.lang).toBe('tg');
  });

  it('a broadcast can target kk and reaches only people whose language is kk', async () => {
    await mkUser(env, 11); await mkUser(env, 12); await mkUser(env, 13);
    await env.admin`update core.users set language_code = 'kk' where id in (11, 12)`;
    const first = await call(env, 'POST', '/v1/admin/actions', { token: staff.owner, body: { name: 'extras.broadcast', input: { text: 'Жаңа жыл құтты болсын', lang: 'kk' }, reason: 'language test of the broadcast' } });
    const r = first.json?.status === 'pending' ? await call(env, 'POST', '/v1/admin/actions', { token: staff.owner, body: { confirm: first.json.token } }) : first;
    expect([r.status, (r.json.result ?? r.json).status]).toEqual([200, 'approved']);
    await env.admin`select core.broadcast_tick(500)`;   // B4 item 6: the worker's tick delivers it
    expect((await env.admin`select count(*)::int as n from core.notifications where kind = 'broadcast'`)[0]!.n).toBe(2);
    expect((await call(env, 'POST', '/v1/admin/actions', { token: staff.owner, body: { name: 'extras.broadcast', input: { text: 'x', lang: 'de' }, reason: 'language test of the broadcast' } })).status).toBe(400);
  });
});

describe('Turkish and Arabic', () => {
  it('GET /v1/questions serves the tr and ar banks separately and a content report in ar is stored with its language', async () => {
    const t = await mkUser(env, 1);
    await seedQuestions(env, 5, 'friends', 'tr'); await seedQuestions(env, 7, 'friends', 'ar');
    const n = async (lang: string) => (await call(env, 'GET', `/v1/questions?topic=friends&lang=${lang}&limit=50`, { token: t })).json.questions.length;
    expect([await n('tr'), await n('ar'), await n('kk')]).toEqual([5, 7, 0]);
    const q = (await env.admin`select id from core.questions where lang = 'ar' limit 1`)[0]!.id;
    expect((await call(env, 'POST', '/v1/content-reports', { token: t, body: { targetKind: 'question', questionId: q, lang: 'ar', reason: 'typo' } })).status).toBe(201);
    expect((await env.admin`select lang from core.content_reports`)[0]!.lang).toBe('ar');
  });
  for (const lang of ['tr', 'ar'] as const) {
    it(`a broadcast can target ${lang} and reaches only people whose language is ${lang}`, async () => {
      await mkUser(env, 11); await mkUser(env, 12); await mkUser(env, 13);
      await env.admin`update core.users set language_code = ${lang} where id in (11, 12)`;
      const first = await call(env, 'POST', '/v1/admin/actions', { token: staff.owner, body: { name: 'extras.broadcast', input: { text: lang === 'ar' ? 'كل عام وأنتم بخير' : 'Yeni yılınız kutlu olsun', lang }, reason: 'language test of the broadcast' } });
      const r = first.json?.status === 'pending' ? await call(env, 'POST', '/v1/admin/actions', { token: staff.owner, body: { confirm: first.json.token } }) : first;
      expect([r.status, (r.json.result ?? r.json).status]).toEqual([200, 'approved']);
      await env.admin`select core.broadcast_tick(500)`;   // B4 item 6: the worker's tick delivers it
      expect((await env.admin`select count(*)::int as n from core.notifications where kind = 'broadcast'`)[0]!.n).toBe(2);
    });
  }
});
