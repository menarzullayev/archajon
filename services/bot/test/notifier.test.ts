import postgres from 'postgres';
import { afterAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { createNotifier, pgNotifications, render, type QueuedNotification } from '../src/notifier.js';
import { BASE, FakeTelegram, connect } from './helpers.js';

const core = postgres(inject('coreUrl'), { max: 3, onnotice: () => {} });
const botSql = connect();
afterAll(async () => { await core.end(); await botSql.end(); });

const tg = new FakeTelegram();
const notifier = createNotifier({ store: pgNotifications(botSql), tg, baseUrl: BASE });
const enqueue = (user: number, kind: string, payload: object, key: string, tx = true) =>
  core`select core.enqueue_notification(${user}, ${kind}, ${core.json(payload as never)}, ${key}, ${tx}) as id`.then((r) => r[0]!.id as string | null);
beforeEach(async () => {
  tg.sent.length = 0; tg.blocked.clear();
  await core`delete from core.notifications`;
  await core`insert into core.users(id, first_name, language_code) values (5101, 'A', 'ru'), (5102, 'B', 'en'), (5103, 'C', 'uz') on conflict do nothing`;
});
const status = async (id: string) => (await core`select status, attempts, error from core.notifications where id = ${id}`)[0]!;

describe('notification sender', () => {
  it('claims what is due, sends it in the stored language with an open-app button, and marks it sent', async () => {
    const a = await enqueue(5101, 'export_ready', { exportId: 'x' }, 'n-export-a');
    const b = await enqueue(5102, 'moderation_action', { kind: 'ban', actionId: 7 }, 'n-mod-b');
    expect(await notifier.drain()).toBe(2);
    const ru = tg.sent.find((s) => s.chatId === 5101)!, en = tg.sent.find((s) => s.chatId === 5102)!;
    expect(ru.text).toContain('Ваши данные готовы');
    expect(en.text).toContain('moderator decision');
    expect((en.buttons![0]![0] as { webApp: string }).webApp).toBe(`${BASE}/app/?startapp=decision_7`);
    expect((await status(a!)).status).toBe('sent');
    expect((await status(b!)).status).toBe('sent');
    expect(await notifier.drain()).toBe(0);   // nothing is sent twice
  });

  it('a user who blocked the bot is marked blocked and never retried; other failures are retried later and give up after 5 tries', async () => {
    const blocked = await enqueue(5101, 'export_ready', {}, 'n-block');
    tg.blocked.add(5101);
    await notifier.drain();
    expect((await status(blocked!)).status).toBe('blocked');
    tg.blocked.clear();
    const flaky = await enqueue(5102, 'export_ready', {}, 'n-flaky');
    const broken = createNotifier({ store: pgNotifications(botSql), tg: { ...tg, sendMessage: async () => { throw new Error('502 bad gateway'); } } as never, baseUrl: BASE });
    for (let i = 1; i <= 5; i++) {
      await broken.drain();
      const s = await status(flaky!);
      expect(s.attempts).toBe(i);
      if (i < 5) { expect(s.status).toBe('pending'); await core`update core.notifications set send_after = now() - interval '1 minute' where id = ${flaky!}`; }
    }
    expect((await status(flaky!)).status).toBe('failed');
    expect(tg.sent).toHaveLength(0);
  });

  it('notifications that are not due yet wait (quiet hours / retry delay); unknown kinds are failed, not sent', async () => {
    const later = await enqueue(5103, 'export_ready', {}, 'n-later');
    await core`update core.notifications set send_after = now() + interval '1 hour' where id = ${later!}`;
    const odd = await enqueue(5103, 'something_new', {}, 'n-odd');
    await notifier.drain();
    expect(tg.sent).toHaveLength(0);
    expect((await status(later!)).status).toBe('pending');
    expect((await status(odd!)).error).toContain('unknown kind');
  });

  it('two senders at once never send the same notification', async () => {
    for (let i = 0; i < 12; i++) await enqueue(5101, 'export_ready', { i }, `n-par-${i}`);
    const other = createNotifier({ store: pgNotifications(botSql), tg, baseUrl: BASE, batch: 5 });
    const a = createNotifier({ store: pgNotifications(botSql), tg, baseUrl: BASE, batch: 5 });
    await Promise.all([other.drain(), a.drain(), other.drain(), a.drain(), other.drain()]);
    expect(tg.sent).toHaveLength(12);
  });
});

describe('render', () => {
  const n = (kind: string, payload: Record<string, unknown>): QueuedNotification => ({ id: 1, userId: 1, kind, payload });
  it('relief decisions have no appeal button; restrictive ones link to the decision; failed jobs say so', () => {
    expect(render(n('moderation_action', { kind: 'unban', lang: 'en' }), BASE)!.buttons).toBeUndefined();
    expect(render(n('moderation_action', { kind: 'warn', actionId: 3, lang: 'en' }), BASE)!.buttons).toHaveLength(1);
    expect(render(n('job_done', { ok: false, lang: 'en' }), BASE)!.text).toContain('could not be completed');
    expect(render(n('moderation_appeal', { accepted: true, lang: 'ru' }), BASE)!.text).toContain('принята');
    expect(render(n('whatever', {}), BASE)).toBeNull();
  });
  it('a refund notice exists in every language and carries no button', () => {
    for (const lang of ['uz', 'ru', 'en']) expect(render(n('payment_refunded', { lang, kind: 'points_pack', stars: 19 }), BASE)!.buttons).toBeUndefined();
    expect(render(n('payment_refunded', { lang: 'ru' }), BASE)!.text).toContain('возвращён');
  });
  it('a declined refund notice exists in every language', () => {
    for (const lang of ['uz', 'ru', 'en']) expect(render(n('refund_rejected', { lang }), BASE)!.text).toContain('/paysupport');
  });
  it('an unsupported language falls back to Uzbek instead of failing', () => {
    expect(render(n('export_failed', { lang: 'xx' }), BASE)!.text).toContain('Ma\'lumotlarni');
  });
});
