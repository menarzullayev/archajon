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
    expect(ru.text).toContain('Твои данные готовы');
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

describe('ARCHA.56: notifications speak the language the person chose in the bot', () => {
  it('the bot language wins over the stored one; never chose (null) or a failing lookup keeps the stored language', async () => {
    // stored (Telegram client) languages: 5101 ru, 5102 en, 5103 uz
    const n = createNotifier({ store: pgNotifications(botSql), tg, baseUrl: BASE,
      langOf: async (u) => { if (u === 5102) throw new Error('state down'); return u === 5101 ? 'uz' : null; } });
    await enqueue(5101, 'export_ready', { exportId: 'x' }, 'n56-a');   // chose uz in the bot
    await enqueue(5102, 'export_ready', { exportId: 'y' }, 'n56-b');   // the lookup fails
    await enqueue(5103, 'export_ready', { exportId: 'z' }, 'n56-c');   // never chose
    expect(await n.drain()).toBe(3);
    const by = (id: number) => tg.sent.find((s) => s.chatId === id)!.text;
    expect(by(5101)).toContain("Ma'lumotlaring tayyor");
    expect(by(5102)).toContain('Your data is ready');
    expect(by(5103)).toContain("Ma'lumotlaring tayyor");
  });
});

describe('a friend\'s answer and the daily cap (owner 2026-12-22, migration 0111)', () => {
  it('a full day of 50 ordinary pushes does not hold a friend answer back; quiet hours still do; a person who muted friend answers gets nothing', async () => {
    await core`insert into core.user_settings(user_id, quiet_enabled) values (5101, false) on conflict (user_id) do update set quiet_enabled = false`;
    await core`insert into core.user_settings(user_id, quiet_enabled, quiet_start, quiet_end) values (5103, true, '00:00', '23:59') on conflict (user_id) do update set quiet_enabled = true, quiet_start = '00:00', quiet_end = '23:59'`;
    await core`insert into core.user_settings(user_id, quiet_enabled, notify_guess) values (5102, false, false) on conflict (user_id) do update set quiet_enabled = false, notify_guess = false`;
    for (let i = 0; i < 50; i++) await enqueue(5101, 'gift_received', {}, `full-${i}`, false);
    await core`update core.notifications set status = 'sent' where user_id = 5101`;   // the day's 50 are already out
    expect(await enqueue(5101, 'guess_received', { score: 9, count: 3 }, 'g-day', false)).not.toBeNull();
    expect(await enqueue(5103, 'guess_received', { score: 7, total: 8, count: 2 }, 'g-night', false)).not.toBeNull();
    expect(await enqueue(5102, 'guess_received', { score: 5, count: 1 }, 'g-muted', false)).toBeNull();
    await notifier.drain();
    expect(tg.sent.find((x) => x.chatId === 5101)?.text).toContain('9/10');   // sent now, past the cap
    expect(tg.sent.some((x) => x.chatId === 5103)).toBe(false);              // quiet hours: waits for the end of the window
    expect(tg.sent.some((x) => x.chatId === 5102)).toBe(false);
    await core`delete from core.user_settings where user_id in (5101, 5102, 5103)`;
  });
});

describe('W2 wishes-opened push (ARCHA.42)', () => {
  const quick = () => createNotifier({ store: pgNotifications(botSql), tg, baseUrl: BASE, batch: 3, pace: async () => {}, isOff: async (u) => u === 5102 });
  it('is sent SILENTLY with an "open the wishes" Mini App button; other kinds keep their sound', async () => {
    await enqueue(5101, 'letters_opened', { count: 4, year: 2027, lang: 'ru' }, 'letters_opened:2027');
    await enqueue(5103, 'export_ready', {}, 'n-loud');
    await quick().drain();
    const w = tg.sent.find((s) => s.chatId === 5101)!, loud = tg.sent.find((s) => s.chatId === 5103)!;
    expect(w.silent).toBe(true); expect(loud.silent).toBeUndefined();
    expect(w.text).toContain('Писем: 4');
    expect((w.buttons![0]![0] as { webApp: string; text: string }).webApp).toBe(`${BASE}/app/?startapp=letters`);
  });
  it('skips a person who pressed /stop after it was queued, marks a blocked chat once and never retries it', async () => {
    const stopped = await enqueue(5102, 'letters_opened', { count: 1, lang: 'en' }, 'letters_opened:2027', true);
    const gone = await enqueue(5101, 'letters_opened', { count: 1, lang: 'ru' }, 'letters_opened:2027', true);
    tg.blocked.add(5101);
    await quick().drain();
    expect((await status(stopped!)).status).toBe('cancelled');
    expect((await status(gone!)).status).toBe('blocked');
    await quick().drain();
    expect(tg.sent).toHaveLength(0);
  });
  it('drains a burst bigger than one batch in one pass and waits between silent sends (about 25 a second)', async () => {
    for (let i = 0; i < 7; i++) await core`insert into core.users(id, first_name) values (${5200 + i}, 'x') on conflict do nothing`;
    for (let i = 0; i < 7; i++) await enqueue(5200 + i, 'letters_opened', { count: 2, lang: 'uz' }, 'letters_opened:2027');
    let waits = 0;
    const n = createNotifier({ store: pgNotifications(botSql), tg, baseUrl: BASE, batch: 3, pace: async () => { waits++; } });
    expect(await n.drain()).toBe(7);
    expect(waits).toBe(7);
    expect(tg.sent.every((s) => s.silent)).toBe(true);
  });
  it('the default pace is 40-50 ms per message', async () => {
    await enqueue(5103, 'letters_opened', { count: 1, lang: 'uz' }, 'letters_opened:2027');
    const t0 = Date.now();
    await createNotifier({ store: pgNotifications(botSql), tg, baseUrl: BASE }).drain();
    expect(Date.now() - t0).toBeGreaterThanOrEqual(35);
  });
});

describe('render', () => {
  it('the wishes-opened text exists in all seven languages with the count and a letters deep link; a bad count is shown as 0', () => {
    for (const lang of ['uz', 'ru', 'en', 'kk', 'tg', 'tr', 'ar']) {
      const r = render({ id: 1, userId: 1, kind: 'letters_opened', payload: { lang, count: 12 } }, BASE)!;
      expect(r.text, lang).toContain('12'); expect(r.text, lang).not.toContain('{n}');
      expect((r.buttons![0]![0] as { webApp: string }).webApp, lang).toBe(`${BASE}/app/?startapp=letters`);
    }
    expect(render({ id: 1, userId: 1, kind: 'letters_opened', payload: { lang: 'en', count: 'x' } }, BASE)!.text).toContain('Letters: 0');
  });
  const n = (kind: string, payload: Record<string, unknown>): QueuedNotification => ({ id: 1, userId: 1, kind, payload });
  it('relief decisions have no appeal button; restrictive ones link to the decision; failed jobs say so', () => {
    // decision 55a: a relief has no decision link, only the plain "open the tree" button (no push is without a button)
    const relief = render(n('moderation_action', { kind: 'unban', lang: 'en' }), BASE)!.buttons!;
    expect(relief).toHaveLength(1);
    expect(JSON.stringify(relief)).not.toContain('decision_');
    expect(render(n('moderation_action', { kind: 'warn', actionId: 3, lang: 'en' }), BASE)!.buttons).toHaveLength(1);
    expect(render(n('job_done', { ok: false, lang: 'en' }), BASE)!.text).toContain('could not be completed');
    expect(render(n('moderation_appeal', { accepted: true, lang: 'ru' }), BASE)!.text).toContain('принята');
    expect(render(n('whatever', {}), BASE)).toBeNull();
    // Moslik testi (B2): both notices open the test in the Mini App, in the reader's language, with the score
    const joined = render(n('compat_joined', { id: 'abc', lang: 'ru' }), BASE)!;
    expect(joined.text).toContain('присоединился');
    expect((joined.buttons![0]![0] as { webApp?: string }).webApp).toContain('startapp=moslik_abc');
    expect(render(n('compat_done', { id: 'abc', score: 67, lang: 'en' }), BASE)!.text).toContain('67%');
    // Kim bu? (B2): the author's name, in the reader's language
    expect(render(n('secret_revealed', { id: 'abc', name: 'Ali', lang: 'ru' }), BASE)!.text).toContain('Ali');
  });
  it('a refund notice exists in every language and carries only the plain open button (decision 55a)', () => {
    for (const lang of ['uz', 'ru', 'en']) expect(render(n('payment_refunded', { lang, kind: 'points_pack', stars: 19 }), BASE)!.buttons).toHaveLength(1);
    expect(render(n('payment_refunded', { lang: 'ru' }), BASE)!.text).toContain('возвращён');
  });
  it('a declined refund notice exists in every language', () => {
    for (const lang of ['uz', 'ru', 'en']) expect(render(n('refund_rejected', { lang }), BASE)!.text).toContain('/paysupport');
  });
  it('an unsupported language falls back to Uzbek instead of failing', () => {
    expect(render(n('export_failed', { lang: 'xx' }), BASE)!.text).toContain('Ma\'lumotlarni');
  });
});

describe('ARCHA.63 M3: letter_received', () => {
  it('is sent as an ordinary (loud) message with the inbox button, and a person who pressed /stop gets it cancelled at send time', async () => {
    const sent = await enqueue(5101, 'letter_received', { hint: 'Z', lang: 'en' }, 'letter:1');
    const stopped = await enqueue(5102, 'letter_received', { hint: 'Z', lang: 'en' }, 'letter:2');
    await createNotifier({ store: pgNotifications(botSql), tg, baseUrl: BASE, isOff: async (u) => u === 5102 }).drain();
    expect((await status(sent!)).status).toBe('sent');
    expect((await status(stopped!)).status).toBe('cancelled');
    const m = tg.sent.find((s) => s.chatId === 5101)!;
    expect(m.silent).toBeUndefined();
    expect(m.text).toContain('Z…');
    expect(m.buttons![0]![0]).toMatchObject({ callbackData: 'lt:in:0', style: 'primary' });
  });
});

describe('the New Year push of a greeting carries its look picture (ARCHA.64)', () => {
  it('the recipient gets the chosen look picture before the push text; a push without a look gets no picture', async () => {
    const sentPics: { user: number; look: string }[] = [];
    const withLooks = createNotifier({ store: pgNotifications(botSql), tg, baseUrl: BASE, looks: { send: async (user, look) => { sentPics.push({ user, look }); }, album: async () => {} } });
    await enqueue(5101, 'link_letter_opened', { role: 'recipient', id: 1, look: 'real' }, 'n-look-real');
    await enqueue(5102, 'link_letter_opened', { role: 'recipient', id: 2 }, 'n-look-none');
    expect(await withLooks.drain()).toBe(2);
    expect(sentPics).toEqual([{ user: 5101, look: 'real' }]);
    expect(tg.sent.filter((s) => s.chatId === 5101 || s.chatId === 5102)).toHaveLength(2);
  });
});
