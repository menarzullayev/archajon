// decision 90: "Botga yuborish" sends the export file to the person's bot chat. The Telegram call is a fake here.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DICTS } from '@archajon/shared';
import { strFromU8, unzipSync } from 'fflate';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DocumentPort } from '../src/documents.ts';
import { call, makeEnv, mkUser, reset, type Env } from './helpers.ts';

const media = mkdtempSync(join(tmpdir(), 'archajon-api-send-'));
mkdirSync(join(media, 'exports'));

class FakeDocuments implements DocumentPort {
  sent: Array<{ chatId: number; bytes: Uint8Array; filename: string; caption?: string | undefined; mime?: string | undefined }> = [];
  answer: 'sent' | 'blocked' | 'failed' = 'sent';
  async send(chatId: number, bytes: Uint8Array, filename: string, opts?: { caption?: string; mime?: string }) {
    if (this.answer === 'sent') this.sent.push({ chatId, bytes, filename, caption: opts?.caption, mime: opts?.mime });
    return this.answer;
  }
}

let env: Env; let docs: FakeDocuments; let guest: string; let other: string;
beforeAll(async () => { docs = new FakeDocuments(); env = await makeEnv({ MEDIA_DIR: media }, { documents: docs }); });
afterAll(async () => { await env.close(); });
beforeEach(async () => {
  await reset(env);
  guest = await mkUser(env, 2, 'Guest'); other = await mkUser(env, 3, 'Other');
  docs.sent = []; docs.answer = 'sent';
});

const ready = async (userId: number) => {
  const [row] = await env.admin`insert into core.data_exports(user_id) values (${userId}) returning id`;
  const id = row!.id as string;
  writeFileSync(join(media, 'exports', `${id}.json`), JSON.stringify({ userId, hello: 'world' }));
  await env.admin`update core.data_exports set status = 'ready', ready_at = now(), expires_at = now() + interval '6 days', asset_path = ${`exports/${id}.json`}, bytes = 10 where id = ${id}`;
  return id;
};

describe('export send to the bot chat (decision 90)', () => {
  it('the owner gets a ZIP document in their own chat: the data as archajon-data.json plus README.txt, with a caption', async () => {
    const id = await ready(2);
    const r = await call(env, 'POST', `/v1/me/export/${id}/send`, { token: guest });
    expect(r.json).toEqual({ sent: true });
    expect(docs.sent).toHaveLength(1);
    const [s] = docs.sent;
    const today = new Date().toISOString().slice(0, 10);
    expect(s!.chatId).toBe(2);
    expect(s!.filename).toBe(`archajon-data-${today}.zip`);
    expect(s!.mime).toBe('application/zip');
    const files = unzipSync(s!.bytes);
    expect(Object.keys(files).sort()).toEqual(['README.txt', 'archajon-data.json']);
    expect(strFromU8(files['archajon-data.json']!)).toBe(JSON.stringify({ userId: 2, hello: 'world' }));
    expect(strFromU8(files['README.txt']!)).toContain(today);
    expect(s!.caption).toBe(DICTS.uz.exportCaption);
    expect(s!.caption).toContain('7 kun');
  });

  it('the caption and the README follow the person\'s language', async () => {
    await env.admin`update core.users set language_code = 'en' where id = 2`;
    const id = await ready(2);
    await call(env, 'POST', `/v1/me/export/${id}/send`, { token: guest });
    const [s] = docs.sent;
    expect(s!.caption).toBe(DICTS.en.exportCaption);
    expect(strFromU8(unzipSync(s!.bytes)['README.txt']!)).toContain(DICTS.en.exportReadme.split('\n')[0]!);
    await env.admin`update core.users set language_code = 'uz' where id = 2`;
  });

  it('another user cannot send someone else\'s export: 404, nothing is sent', async () => {
    const id = await ready(2);
    expect((await call(env, 'POST', `/v1/me/export/${id}/send`, { token: other })).status).toBe(404);
    expect(docs.sent).toEqual([]);
  });

  it('not ready = 409, bad id = 400, no token = 401', async () => {
    const [row] = await env.admin`insert into core.data_exports(user_id) values (2) returning id`;
    expect((await call(env, 'POST', `/v1/me/export/${row!.id}/send`, { token: guest })).json).toEqual({ error: 'NOT_READY' });
    expect((await call(env, 'POST', '/v1/me/export/not-a-uuid/send', { token: guest })).status).toBe(400);
    expect((await call(env, 'POST', `/v1/me/export/${row!.id}/send`)).status).toBe(401);
  });

  it('a person who has not started the bot (Telegram 403) is told so: 409 BOT_CHAT_UNAVAILABLE', async () => {
    const id = await ready(2);
    docs.answer = 'blocked';
    expect((await call(env, 'POST', `/v1/me/export/${id}/send`, { token: guest })).json).toEqual({ error: 'BOT_CHAT_UNAVAILABLE' });
  });

  it('a failed Telegram call is 502 SEND_FAILED', async () => {
    const id = await ready(2);
    docs.answer = 'failed';
    expect((await call(env, 'POST', `/v1/me/export/${id}/send`, { token: guest })).json).toEqual({ error: 'SEND_FAILED' });
  });
});
