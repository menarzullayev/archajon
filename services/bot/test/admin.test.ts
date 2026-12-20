import { randomBytes } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { parseKeyRing, t } from '@archajon/shared';
import { createAdminWatcher, formatDailyReport, pgCursor, shortRef, type AdminCursor } from '../src/admin.js';
import { AdminCallError, httpAdmin, type AdminPort, type AdminRequest, type AdminResult } from '../src/admin-port.js';
import { createApp } from '../src/app.js';
import { createBot } from '../src/bot.js';
import { signedHeaders } from '../src/hmac.js';
import { createNotifier, render, type NotificationsPort } from '../src/notifier.js';
import { pgState } from '../src/state.js';
import { pgSupport } from '../src/support.js';
import { BASE, FakeApi, FakeLedger, FakeTelegram, HMAC_KEY, PATH_SECRET, USERNAME, WEBHOOK_SECRET, connect, msg, uid } from './helpers.js';

const OWNER = 5551; const sql = connect();
afterAll(async () => { await sql.end(); });

/** The API, scripted: every call is recorded; a medium/high request with `prepare` is answered "pending", a low one "done" with the result set by the test. */
class FakeAdmin implements AdminPort {
  calls: AdminRequest[] = [];
  error: AdminCallError | null = null;
  results = new Map<string, unknown>();
  async call(req: AdminRequest): Promise<AdminResult> {
    this.calls.push(req);
    if (this.error) throw this.error;
    if (req.confirm) return { status: 'done', action: 'users.ban', result: { actionId: 7 } };
    if (req.cancel) return { status: 'cancelled' };
    if (req.prepare) return { status: 'pending', token: TOKEN, expiresAt: '2030-01-01T00:00:00.000Z', action: req.name!, risk: 'medium', preview: req.input ?? {} };
    return { status: 'done', action: req.name!, result: this.results.get(req.name!) ?? {} };
  }
}
const TOKEN = '11111111-2222-4333-8444-555555555555';

function boot() {
  const tg = new FakeTelegram(); const admin = new FakeAdmin();
  const bot = createBot({ token: '123:test-token', username: USERNAME, baseUrl: BASE, ledger: new FakeLedger(), api: new FakeApi(), tg, state: pgState(sql), admin: { ownerId: OWNER, port: admin } });
  const owner = { id: OWNER, is_bot: false, first_name: 'Owner', language_code: 'uz' };
  const say = async (text: string, from: typeof owner = owner, chat: 'private' | 'group' = 'private') => { await bot.handleUpdate(msg(text, { from, chat }) as never); return tg.sent.at(-1); };
  const press = async (data: string, from: typeof owner = owner, inPrivate = true) =>
    bot.handleUpdate({ update_id: uid(), callback_query: { id: `cb${uid()}`, from, chat_instance: 'x', data, message: { message_id: 1, date: 1, chat: inPrivate ? { id: from.id, type: 'private', first_name: 'x' } : { id: -100, type: 'group', title: 'g' }, from: { id: 1, is_bot: true, first_name: 'b' }, text: 'x' } } } as never);
  return { tg, admin, bot, owner, say, press, stranger: { ...owner, id: uid() } };
}
beforeEach(async () => { await sql`delete from bot.user_state`; await sql`delete from bot.rate_limit_counters`; });

const REPORT = {
  users: { total: 120, h24: 14 }, trees: { total: 80, h24: 9 }, guesses: { total: 300, h24: 41 }, active: { total: 70, h24: 33, twoDays: 21 },
  wishes: { written: 50, written24: 6, pending: 44, opened: 6, pushSent: 5, pushWaiting: 1, pushFailed: 0 }, errors: { failedSchedules: 1, notificationsFailed24h: 2 },
  money: { recent: { count: 3, stars: 57 }, total: { count: 8, stars: 190 }, refunds: { count: 1, stars: 19 }, refundRequests: 2 },
  sources: [{ source: 'beta_anna', users: 30, users24: 5, trees: 20, guesses: 90, purchases: 2 }, { source: '-', users: 90, users24: 9, trees: 60, guesses: 210, purchases: 6 }],
};
const LONG = 'stxn_AbCdEfGhIjKlMnOp_0123';   // a Telegram payment id: only first 8 + last 4 may reach the owner's chat
it('W1-6: shortRef keeps first 8 and last 4 of a long id and never the whole of a short one', () => {
  expect(shortRef(LONG)).toBe('stxn_AbC…0123');
  expect(shortRef('abcdefghijkl')).toBe('…ijkl');
  expect(shortRef('abcdefghijklm')).toBe('abcdefgh…jklm');
});

describe('ARCHA.30 A2: only the owner, only in a private chat', () => {
  const COMMANDS = ['admin', 'refunds', 'flags', 'user 5', 'ban 5 1 spam', 'unban 5 mistake', 'reports', 'appeals', 'support', 'stats', 'flags_on x y', 'flags_off x y', 'promo', 'broadcast hi', 'system', 'reply 1 hi', 'charge 1 ch_1', 'adjust 5 5 why', 'prices'];
  it('every admin command from anybody else is just an unknown command, and the API is never called', async () => {
    const b = boot();
    for (const c of COMMANDS) {
      const a = await b.say(`/${c}`, b.stranger);
      expect(a!.text, c).toBe(t('uz', 'unknown'));
    }
    expect(b.admin.calls).toEqual([]);
  });
  it('the owner in a group gets nothing (not even the "unknown command" of the private chat), and the API is never called', async () => {
    const b = boot();
    const n = b.tg.sent.length;
    for (const c of COMMANDS) await b.say(`/${c}`, b.owner, 'group');
    expect(b.tg.sent.length).toBe(n);
    expect(b.admin.calls).toEqual([]);
  });
  it('buttons: a press from anybody else, or from the owner in a group, does nothing and is still answered', async () => {
    const b = boot();
    for (const data of [`adm:ok:${TOKEN}`, 'adm:ra:5', 'adm:fc:5', 'adm:us:5']) {
      await b.press(data, b.stranger);
      await b.press(data, b.owner, false);
    }
    expect(b.admin.calls).toEqual([]);
    expect(b.tg.callbacks).toHaveLength(8);
  });
  it('the owner is not rate limited in chat: 25 commands in a minute are all answered', async () => {
    const b = boot();
    for (let i = 0; i < 25; i++) await b.say('/admin');
    expect(b.tg.sent).toHaveLength(25);
  });
  it('without the admin dependency (OWNER_CHAT_ID not set) the commands do not exist at all', async () => {
    const tg = new FakeTelegram();
    const bot = createBot({ token: '123:test-token', username: USERNAME, baseUrl: BASE, ledger: new FakeLedger(), api: new FakeApi(), tg, state: pgState(sql) });
    await bot.handleUpdate(msg('/admin', { from: { id: OWNER, is_bot: false, first_name: 'O', language_code: 'uz' } }) as never);
    expect(tg.sent.at(-1)!.text).toBe(t('uz', 'unknown'));
  });
});

describe('ARCHA.30 A2: commands ask the API, and anything that changes something asks for a confirmation button first', () => {
  it('/admin shows the menu with every command', async () => {
    const b = boot();
    const a = await b.say('/admin');
    expect(a!.text).toBe(t('uz', 'adminMenu'));
    for (const c of ['/refunds', '/flags', '/user', '/ban', '/unban', '/reports', '/appeals', '/support', '/stats', '/flags_on', '/flags_off', '/promo', '/broadcast', '/system']) expect(a!.text, c).toContain(c);
  });
  it('reads (low risk) go straight through with the right action and input, and nothing is prepared', async () => {
    const b = boot();
    b.admin.results.set('finance.refunds_list', { requests: [{ id: 4, userId: 9, telegramChargeId: LONG, reason: 'oops' }] });
    b.admin.results.set('finance.flags_list', { flags: [{ id: 6, userId: 9, kind: 'velocity', score: 80 }] });
    b.admin.results.set('content.reports_list', { reports: [{ id: 3, targetKind: 'question', questionId: 12, textKey: null, reason: 'typo' }] });
    b.admin.results.set('moderation.appeals_list', { appeals: [{ id: 2, actionKind: 'ban', actionReason: 'spam', body: 'I did nothing' }] });
    b.admin.results.set('support.tickets_list', { tickets: [{ id: 1, topic: 'payment', userId: 9, messages: 2, chargeId: null }] });
    b.admin.results.set('extras.owner_stats', { live: { users: 10 }, funnel: [{ name: 'start_pressed.v1', events: 5, people: 3 }] });
    b.admin.results.set('system.status', { services: { api: true, ledger: true, bot: false }, schedules: [{ name: 'a.b', lastStatus: 'failed', lastRunAt: '2026-12-15T10:00:00Z' }], backups: [{ kind: 'dump', lastOkAt: null, failures7d: 1 }] });
    b.admin.results.set('system.flags_list', { flags: [{ key: 'guest_mode', enabled: true }] });
    b.admin.results.set('extras.promo_list', { promos: [{ code: 'NY27', rewardPoints: 5, used: 1, maxUses: 10, active: true }] });
    b.admin.results.set('users.card', { id: 12, name: 'Z***' });
    for (const c of ['/refunds', '/flags', '/user 12', '/reports', '/appeals', '/support', '/stats', '/system', '/promo']) await b.say(c);
    expect(b.admin.calls.map((c) => [c.name, c.prepare ?? false, c.reason ?? null])).toEqual([
      ['finance.refunds_list', false, null], ['finance.flags_list', false, null], ['users.card', false, null], ['content.reports_list', false, null], ['moderation.appeals_list', false, null],
      ['support.tickets_list', false, null], ['extras.owner_stats', false, null], ['system.status', false, null], ['system.flags_list', false, null], ['extras.promo_list', false, null],
    ]);
    const text = b.tg.sent.map((s) => s.text).join('\n');
    expect(text).toContain('stxn_AbC…0123'); expect(text).not.toContain(LONG); expect(text).toContain('velocity'); expect(text).toContain('Z***'); expect(text).toContain('start_pressed.v1'); expect(text).toContain('NY27'); expect(text).toContain('bot down');
  });
  it('each list item carries its decision buttons (refund approve/reject, fraud flag confirm/dismiss, content report fixed/dismiss, appeal accept/reject)', async () => {
    const b = boot();
    b.admin.results.set('finance.refunds_list', { requests: [{ id: 4, userId: 9, telegramChargeId: 'ch_4', reason: null }] });
    b.admin.results.set('finance.flags_list', { flags: [{ id: 6, userId: 9, kind: 'velocity', score: 80 }] });
    b.admin.results.set('content.reports_list', { reports: [{ id: 3, targetKind: 'question', questionId: 12, reason: 'typo' }] });
    b.admin.results.set('moderation.appeals_list', { appeals: [{ id: 2, actionKind: 'ban', actionReason: 'spam', body: 'x' }] });
    const data = async (c: string) => { await b.say(c); return (b.tg.sent.at(-1)!.buttons ?? []).flat().map((x) => ('callbackData' in x ? x.callbackData : '')); };
    expect(await data('/refunds')).toEqual(['adm:ra:4', 'adm:rr:4']);
    expect(await data('/flags')).toEqual(['adm:fc:6', 'adm:fd:6']);
    expect(await data('/reports')).toEqual(['adm:cf:3', 'adm:cd:3']);
    expect(await data('/appeals')).toEqual(['adm:aa:2', 'adm:ar:2']);
    for (const m of b.tg.sent) for (const row of m.buttons ?? []) for (const bt of row) if ('callbackData' in bt) expect(Buffer.byteLength(bt.callbackData), bt.callbackData).toBeLessThanOrEqual(64);
  });
  it('a nothing-to-do list says so', async () => {
    const b = boot();
    b.admin.results.set('finance.refunds_list', { requests: [] });
    expect((await b.say('/refunds'))!.text).toBe(t('uz', 'adminNone'));
  });
  it('/ban asks the API to PREPARE (never to run) and shows the preview with a confirm and a cancel button carrying the API\'s own token', async () => {
    const b = boot();
    const a = await b.say('/ban 5 24 spam in letters');
    expect(b.admin.calls).toEqual([{ name: 'users.ban', input: { userId: 5, hours: 24 }, reason: 'spam in letters', prepare: true }]);
    expect(a!.text).toContain('users.ban'); expect(a!.text).toContain('userId: 5');
    expect(a!.buttons).toEqual([[{ text: t('uz', 'btnAdminOk'), callbackData: `adm:ok:${TOKEN}`, style: 'primary' }, { text: t('uz', 'btnAdminNo'), callbackData: `adm:no:${TOKEN}` }]]);
    await b.say('/ban 5 perm because it is a bot');
    expect(b.admin.calls.at(-1)).toMatchObject({ input: { userId: 5, hours: null }, reason: 'because it is a bot' });
  });
  it('the confirm button releases the token; the cancel button drops it; a press from another chat does nothing', async () => {
    const b = boot();
    await b.press(`adm:ok:${TOKEN}`);
    expect(b.admin.calls.at(-1)).toEqual({ confirm: TOKEN });
    expect(b.tg.sent.at(-1)!.text).toContain('users.ban');
    await b.press(`adm:no:${TOKEN}`);
    expect(b.admin.calls.at(-1)).toEqual({ cancel: TOKEN });
    expect(b.tg.sent.at(-1)!.text).toBe(t('uz', 'adminCancelled'));
    const n = b.admin.calls.length;
    await b.press(`adm:ok:${TOKEN}`, b.stranger);
    expect(b.admin.calls.length).toBe(n);
  });
  it('decision buttons prepare the matching action with a fixed reason and show the confirmation', async () => {
    const b = boot();
    const want: Record<string, [string, Record<string, unknown>]> = {
      'adm:ra:4': ['finance.refund_approve', { id: 4 }], 'adm:rr:4': ['finance.refund_reject', { id: 4 }],
      'adm:fc:6': ['finance.flag_review', { id: 6, status: 'confirmed' }], 'adm:fd:6': ['finance.flag_review', { id: 6, status: 'dismissed' }],
      'adm:cf:3': ['content.report_status', { id: 3, status: 'fixed' }], 'adm:cd:3': ['content.report_status', { id: 3, status: 'dismissed' }],
      'adm:aa:2': ['moderation.appeal_decide', { id: 2, accept: true }], 'adm:ar:2': ['moderation.appeal_decide', { id: 2, accept: false }],
    };
    for (const [data, [name, input]] of Object.entries(want)) {
      await b.press(data);
      expect(b.admin.calls.at(-1), data).toEqual({ name, input, reason: 'owner decision via bot', prepare: true });
      expect(b.tg.sent.at(-1)!.buttons![0]![0], data).toMatchObject({ callbackData: `adm:ok:${TOKEN}` });
    }
  });
  it('/user shows a masked card with a "show" button; the button asks for the real card with a reason (the API logs it)', async () => {
    const b = boot();
    b.admin.results.set('users.card', { id: 12, name: 'Z***' });
    b.admin.results.set('users.card_show', { id: 12, firstName: 'Zarina' });
    const a = await b.say('/user 12');
    expect(a!.text).toContain('Z***');
    expect(a!.buttons![0]![0]).toMatchObject({ callbackData: 'adm:us:12' });
    await b.press('adm:us:12');
    expect(b.admin.calls.at(-1)).toEqual({ name: 'users.card_show', input: { userId: 12 }, reason: 'owner opened the card via bot' });
    expect(b.tg.sent.at(-1)!.text).toContain('Zarina');
  });
  it('/user @name looks the person up first (masked search) and refuses when there is not exactly one match', async () => {
    const b = boot();
    b.admin.results.set('users.search', { users: [{ id: 77, name: 'Z***' }] });
    await b.say('/user @zarina_u');
    expect(b.admin.calls.map((c) => c.name)).toEqual(['users.search', 'users.card']);
    expect(b.admin.calls[0]!.input).toEqual({ q: 'zarina_u' });
    expect(b.admin.calls[1]!.input).toEqual({ userId: 77 });
    b.admin.results.set('users.search', { users: [] });
    b.admin.calls.length = 0;
    expect((await b.say('/user @nobody_here'))!.text).toContain('/user <id|@username>');
    b.admin.results.set('users.search', { users: [{ id: 1 }, { id: 2 }] });
    expect((await b.say('/ban @ambiguous 1 reason here'))!.text).toContain('/ban');
    expect(b.admin.calls.every((c) => c.name === 'users.search')).toBe(true);
  });
  it('wrong usage never reaches the API: it answers with the usage line', async () => {
    const b = boot();
    const usage = t('uz', 'adminUsage').split('{')[0]!.trim();
    for (const c of ['/user', '/user abc', '/ban', '/ban 5', '/ban 5 24', '/ban 5 xx reason here', '/ban 5 24 ab', '/unban 5', '/support abc', '/reply', '/reply 1', '/charge 1', '/flags_on', '/flags_on key', '/promo new', '/promo new ab 5', '/promo off', '/broadcast', '/adjust 5 0 reason', '/adjust 5 x reason', '/adjust 5 5 no']) {
      const a = await b.say(c);
      expect(a!.text.startsWith(usage), c).toBe(true);
    }
    expect(b.admin.calls).toEqual([]);
  });
  it('the other prepare-and-confirm commands send the right action and input', async () => {
    const b = boot();
    for (const c of ['/unban 5 it was a mistake', '/reply 3 we fixed it', '/charge 3 ch_77', '/flags_on guest_mode enabling for tests', '/flags_off guest_mode back off', '/promo new NY27 5 100 30', '/promo off NY27', '/broadcast Happy new year', '/adjust 5 -3 correcting an error', '/prices']) await b.say(c);
    expect(b.admin.calls.map((c) => [c.name, c.input, c.prepare])).toEqual([
      ['users.unban', { userId: 5 }, true], ['support.reply', { ticketId: 3, text: 'we fixed it' }, true], ['support.link_charge', { ticketId: 3, chargeId: 'ch_77' }, true],
      ['system.flag_set', { key: 'guest_mode', enabled: true }, true], ['system.flag_set', { key: 'guest_mode', enabled: false }, true],
      ['extras.promo_create', { code: 'NY27', rewardPoints: 5, maxUses: 100, validDays: 30 }, true], ['extras.promo_deactivate', { code: 'NY27' }, true],
      ['extras.broadcast', { text: 'Happy new year' }, true], ['finance.points_adjust', { userId: 5, amount: -3 }, true], ['extras.prices_apply', { pricesVersion: expect.stringMatching(/^\d{4}-\d{2}-\d{2}\.\d+$/) }, true],
    ]);
  });
  it('decision 55c: the open-ticket list shows 10 a page; "next" and "previous" rewrite the list in place, the middle button only answers', async () => {
    const b = boot();
    b.admin.results.set('support.tickets_list', { tickets: Array.from({ length: 23 }, (_, i) => ({ id: i + 1, topic: 'payment', userId: 9, messages: 1, chargeId: null })) });
    const first = await b.say('/support');
    expect(first!.text.split('\n')).toHaveLength(10);
    const nav = (rows: Array<Array<{ text: string; callbackData?: string }>> | undefined) => (rows ?? []).flat().filter((x) => x.callbackData?.startsWith('adm:sp:') || x.callbackData === 'pg:noop');
    expect(nav(first!.buttons as never).map((x) => x.callbackData)).toEqual(['pg:noop', 'adm:sp:1']);
    expect(first!.buttons!.flat().length).toBeGreaterThanOrEqual(3);   // the page row and the Mini App footer
    await b.press('adm:sp:1');
    const mid = b.tg.textEdits.at(-1)!;
    expect(mid.text.split('\n')).toHaveLength(10);
    expect(mid.text).toContain('#11 ');
    expect(nav(mid.buttons as never).map((x) => x.callbackData)).toEqual(['adm:sp:0', 'pg:noop', 'adm:sp:2']);
    await b.press('adm:sp:2');
    const last = b.tg.textEdits.at(-1)!;
    expect(last.text.split('\n')).toHaveLength(3);
    expect(nav(last.buttons as never).map((x) => x.callbackData)).toEqual(['adm:sp:1', 'pg:noop']);
    await b.press('adm:sp:1', b.stranger);   // somebody else's press changes nothing
    expect(b.tg.textEdits).toHaveLength(2);
  });
  it('/support <id> reads the thread with a reason and prints it', async () => {
    const b = boot();
    b.admin.results.set('support.ticket_show', { id: 3, topic: 'payment', userId: 9, thread: [{ author: 'user', body: 'my payment is missing' }, { author: 'staff', body: 'checking' }] });
    const a = await b.say('/support 3');
    expect(b.admin.calls.at(-1)).toEqual({ name: 'support.ticket_show', input: { ticketId: 3 }, reason: 'owner reading via bot' });
    expect(a!.text).toContain('my payment is missing'); expect(a!.text).toContain('→ checking');
  });
  it('an API refusal is shown as a short message with its code and never throws: FORBIDDEN, LIMIT_REACHED, CONFIRM_INVALID, an unreachable API', async () => {
    const b = boot();
    for (const code of ['FORBIDDEN', 'LIMIT_REACHED', 'CONFIRM_INVALID', 'UNAVAILABLE']) {
      b.admin.error = new AdminCallError(code === 'UNAVAILABLE' ? 0 : 403, code);
      const want = t('uz', 'adminFailed').replace('{code}', code);
      await b.say('/refunds'); expect(b.tg.sent.at(-1)!.text, code).toBe(want);
      await b.say('/ban 5 1 some reason'); expect(b.tg.sent.at(-1)!.text, code).toBe(want);
      await b.press(`adm:ok:${TOKEN}`); expect(b.tg.sent.at(-1)!.text, code).toBe(want);
    }
    expect(b.tg.callbacks.length).toBe(4);   // every press was answered
  });
  it('the owner\'s language is used (ru)', async () => {
    const b = boot();
    await pgState(sql).setLang(OWNER, 'ru');
    expect((await b.say('/admin'))!.text).toBe(t('ru', 'adminMenu'));
  });
});

describe('ARCHA.30 A2: the HTTP port to the API', () => {
  it('signs `${timestamp}.${rawBody}`, names the owner as the actor, and returns the answer; errors keep the API\'s code', async () => {
    const seen: { url: string; body: string; headers: Record<string, string> }[] = [];
    const f = (status: number, json: unknown) => (async (url: string, init: RequestInit) => { seen.push({ url, body: String(init.body), headers: init.headers as Record<string, string> }); return new Response(JSON.stringify(json), { status }); }) as unknown as typeof fetch;
    const ok = await httpAdmin('http://api.test', HMAC_KEY, OWNER, f(200, { status: 'done', action: 'users.search', result: { users: [] } })).call({ name: 'users.search', input: { q: 'x' } });
    expect(ok).toEqual({ status: 'done', action: 'users.search', result: { users: [] } });
    expect(seen[0]!.url).toBe('http://api.test/internal/admin/actions');
    expect(JSON.parse(seen[0]!.body)).toEqual({ actor: OWNER, name: 'users.search', input: { q: 'x' } });
    expect(seen[0]!.headers['x-internal-signature']).toMatch(/^[0-9a-f]{64}$/);
    await expect(httpAdmin('http://api.test', HMAC_KEY, OWNER, f(403, { error: 'FORBIDDEN' })).call({ name: 'x' })).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });
    await expect(httpAdmin('http://api.test', HMAC_KEY, OWNER, f(500, 'nope')).call({ name: 'x' })).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    await expect(httpAdmin('http://api.test', HMAC_KEY, OWNER, f(200, { status: 'weird' })).call({ name: 'x' })).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    await expect(httpAdmin('http://api.test', HMAC_KEY, OWNER, (async () => { throw new Error('down'); }) as never).call({ name: 'x' })).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });
});

describe('ARCHA.30 A2: push messages and the daily summary', () => {
  class Poll implements AdminPort {
    poll = { refunds: [] as any[], flags: [] as any[], contentReports: [] as any[], failedSchedules: [] as any[] };
    summaryCalls = 0; polls: Record<string, unknown>[] = []; down = false;
    async call(req: AdminRequest): Promise<AdminResult> {
      if (this.down) throw new AdminCallError(0, 'UNAVAILABLE');
      if (req.name === 'inbox.poll') { this.polls.push(req.input!); return { status: 'done', action: 'inbox.poll', result: this.poll }; }
      this.summaryCalls++;
      return { status: 'done', action: 'inbox.summary', result: { newUsers: 12, refundRequests: 1, openFlags: 2, contentReports: 3, appeals: 4, openTickets: 5, failedSchedules: 0, report: REPORT } };
    }
  }
  const ownerId = 6661;
  const mk = (now: Date) => {
    const tg = new FakeTelegram(); const admin = new Poll(); const store = pgCursor(sql, ownerId);
    const w = createAdminWatcher({ ownerId, admin, send: (c, tx, b) => tg.sendMessage(c, tx, b), store, now: () => now, summaryHourUtc: 4 });
    return { tg, admin, store, w };
  };
  beforeEach(async () => { await sql`delete from bot.user_state where user_id = ${ownerId}`; });
  const ids = (m: { buttons?: unknown } | undefined) => ((m?.buttons as { callbackData?: string }[][] | undefined)?.[0] ?? []).map((b) => b.callbackData);
  it('the first pass only records where things stand (no backlog dump, no summary); later passes push each new item exactly once with its decision buttons', async () => {
    const x = mk(new Date('2026-12-15T10:00:00Z'));
    x.admin.poll.refunds = [{ id: 4, userId: 9, chargeId: 'ch_4', reason: null }]; x.admin.poll.flags = [{ id: 6, userId: 9, kind: 'velocity', score: 80 }];
    expect(await x.w.pass()).toEqual({ pushed: 0 });
    expect(x.tg.sent).toEqual([]);
    expect(await x.store.load()).toMatchObject({ refund: 4, flag: 6, contentReport: 0, summaryDay: '2026-12-15' });
    expect(x.admin.polls[0]).toEqual({});
    x.admin.poll = { refunds: [{ id: 5, userId: 9, chargeId: LONG, reason: 'oops' }], flags: [{ id: 7, userId: 8, kind: 'multi_account', score: 90 }], contentReports: [{ id: 3, targetKind: 'question', questionId: 12, textKey: null, reason: 'typo' }], failedSchedules: [{ key: 'a.b@2026-12-15T09:00:00.000Z', name: 'a.b', lastError: 'boom' }] };
    expect(await x.w.pass()).toEqual({ pushed: 4 });
    expect(x.admin.polls[1]).toEqual({ refund: 4, flag: 6, contentReport: 0, failedSeen: [] });
    const [refund, flag, report, schedule] = x.tg.sent;
    expect(refund!.chatId).toBe(ownerId);
    expect(refund!.text).toContain('#5'); expect(refund!.text).toContain('stxn_AbC…0123'); expect(refund!.text).not.toContain(LONG);   // W1-6
    expect(ids(refund)).toEqual(['adm:ra:5', 'adm:rr:5']);
    expect(ids(flag)).toEqual(['adm:fc:7', 'adm:fd:7']);
    expect(ids(report)).toEqual(['adm:cf:3', 'adm:cd:3']);
    expect(schedule!.text).toContain('a.b'); expect(schedule!.text).toContain('boom'); expect(schedule!.buttons).toBeUndefined();
    x.admin.poll = { refunds: [], flags: [], contentReports: [], failedSchedules: [] };
    expect(await x.w.pass()).toEqual({ pushed: 0 });
    expect(x.admin.polls[2]).toEqual({ refund: 5, flag: 7, contentReport: 3, failedSeen: ['a.b@2026-12-15T09:00:00.000Z'] });
  });
  it('the daily summary is sent once a day, only after the configured hour', async () => {
    const early = mk(new Date('2026-12-15T03:00:00Z'));
    await early.w.pass();                       // first pass: records the day
    await sql`update bot.user_state set data = jsonb_set(data, '{adminCursor,summaryDay}', '"2026-12-14"') where user_id = ${ownerId}`;
    await early.w.pass();
    expect(early.admin.summaryCalls).toBe(0);   // 03:00 UTC: too early
    const at = (iso: string) => createAdminWatcher({ ownerId, admin: early.admin, send: (c, tx, b) => early.tg.sendMessage(c, tx, b), store: early.store, now: () => new Date(iso), summaryHourUtc: 4 });
    const later = at('2026-12-15T05:00:00Z');
    await later.pass();
    expect(early.admin.summaryCalls).toBe(1);
    expect(early.tg.sent.at(-2)!.text).toContain('12'); expect(early.tg.sent.at(-2)!.text).toContain(t('uz', 'adminSummary').split('\n')[0]!);
    await later.pass();
    expect(early.admin.summaryCalls).toBe(1);   // once a day
    await at('2026-12-16T05:00:00Z').pass();
    expect(early.admin.summaryCalls).toBe(2);
  });
  it('decision 55a: with a footer every push has a button (the failed-schedule push, the summary and the daily report have none of their own)', async () => {
    const x = mk(new Date('2026-12-15T05:00:00Z'));
    await x.w.pass();
    await sql`update bot.user_state set data = jsonb_set(data, '{adminCursor,summaryDay}', '"2026-12-14"') where user_id = ${ownerId}`;
    x.admin.poll = { refunds: [], flags: [], contentReports: [], failedSchedules: [{ key: 'a.b@x', name: 'a.b', lastError: 'boom' }] };
    const w = createAdminWatcher({ ownerId, admin: x.admin, send: (c, tx, b) => x.tg.sendMessage(c, tx, b), store: x.store, now: () => new Date('2026-12-15T05:00:00Z'), summaryHourUtc: 4, footer: (l) => ({ text: t(l, 'btnOpen'), webApp: 'https://example.test/app/' }) });
    await w.pass();
    expect(x.tg.sent.length).toBeGreaterThanOrEqual(3);
    for (const m of x.tg.sent) expect((m.buttons ?? []).flat().length, m.text.slice(0, 40)).toBeGreaterThanOrEqual(1);
  });
  it('W4: the daily report follows the summary once a day; the day is stored BEFORE sending, so a failed send never repeats; the payment queue is shown', async () => {
    const x = mk(new Date('2026-12-15T05:00:00Z'));
    await x.w.pass();
    await sql`update bot.user_state set data = jsonb_set(data, '{adminCursor,summaryDay}', '"2026-12-14"') where user_id = ${ownerId}`;
    const w = createAdminWatcher({ ownerId, admin: x.admin, send: (c, tx, b) => x.tg.sendMessage(c, tx, b), store: x.store, now: () => new Date('2026-12-15T05:00:00Z'), summaryHourUtc: 4, payQueue: async () => ({ pending: 2, failed: 1, oldestPendingSeconds: 600 }) });
    await w.pass();
    const report = x.tg.sent.at(-1)!.text;
    expect(x.tg.sent).toHaveLength(2);
    expect(report).toContain('Kunlik hisobot, 2026-12-15'); expect(report).toContain('14 / 120'); expect(report).toContain('2+ kun faol: 21');
    expect(report).toContain('3 (57 ⭐) / 8 (190 ⭐)'); expect(report).toContain('tilaklar'.slice(0, 0) + 'kutilmoqda 44, ochilgan 6'); expect(report).toContain('2 / 1 (10 min)');
    expect(report).toContain('beta_anna: +5 / 30 · 20 · 90 · 2'); expect(report.indexOf('beta_anna')).toBeLessThan(report.indexOf('-: +9'));
    await w.pass();
    expect(x.tg.sent).toHaveLength(2);   // once a day
    // the report send fails: the summary day stays stored, nothing is repeated in the next minute
    await sql`update bot.user_state set data = jsonb_set(data, '{adminCursor,summaryDay}', '"2026-12-14"') where user_id = ${ownerId}`;
    let n = 0; const logs: string[] = [];
    const flaky = createAdminWatcher({ ownerId, admin: x.admin, send: async (c, tx, b) => { if (++n === 1) throw new Error('telegram down'); await x.tg.sendMessage(c, tx, b); }, store: x.store, now: () => new Date('2026-12-15T05:00:00Z'), summaryHourUtc: 4, log: (m) => logs.push(m) });
    await expect(flaky.pass()).rejects.toThrow('telegram down');   // the summary itself could not be sent
    await flaky.pass();
    expect(n).toBe(1);   // the day was stored first: nothing is repeated
    expect((await x.store.load())!.summaryDay).toBe('2026-12-15');
  });
  it('W4: the report text exists in all seven languages, has no unfilled placeholder, stays under 4096 characters with 500 sources, and survives missing money and queue', () => {
    for (const lang of ['uz', 'ru', 'en', 'kk', 'tg', 'tr', 'ar'] as const) {
      const txt = formatDailyReport(lang, '2026-12-15', REPORT, { pending: 0, failed: 0, oldestPendingSeconds: null });
      expect(txt, lang).not.toMatch(/\{\w+\}/); expect(txt, lang).toContain('beta_anna');
    }
    const many = { ...REPORT, sources: Array.from({ length: 500 }, (_, i) => ({ source: `beta_${'x'.repeat(40)}${i}`, users: 9999, users24: 999, trees: 9999, guesses: 99999, purchases: 999 })) };
    const big = formatDailyReport('ru', '2026-12-15', many, null);
    expect(big.length).toBeLessThanOrEqual(4096); expect(big.endsWith('…')).toBe(true);
    const bare = formatDailyReport('uz', '2026-12-15', { ...REPORT, money: null }, null);
    expect(bare).toContain('Sotib olishlar (kecha+bugun / jami): - (- ⭐) / - (- ⭐)'); expect(bare).toContain('to\'lov navbati (kutmoqda / xato): -');
  });
  it('an API that is down makes the pass fail loudly (so the timer logs it) and changes no cursor', async () => {
    const x = mk(new Date('2026-12-15T10:00:00Z'));
    await x.w.pass();
    const before = await x.store.load();
    x.admin.down = true;
    await expect(x.w.pass()).rejects.toBeInstanceOf(AdminCallError);
    expect(await x.store.load()).toEqual(before);
  });
  it('the cursor lives in the owner\'s bot.user_state row next to the language and the /stop switch, which a save does not touch', async () => {
    await pgState(sql).setLang(ownerId, 'ru');
    await pgState(sql).setNotifyOff(ownerId, true);
    const store = pgCursor(sql, ownerId);
    const c: AdminCursor = { refund: 1, flag: 2, contentReport: 3, failedSeen: ['x'], summaryDay: '2026-12-15' };
    await store.save(c);
    expect(await store.load()).toEqual(c);
    expect(await pgState(sql).get(ownerId)).toEqual({ lang: 'ru', notifyOff: true });
    await store.save({ ...c, refund: 9 });
    expect((await store.load())!.refund).toBe(9);
    expect(await pgCursor(sql, 424242).load()).toBeNull();
  });
});

describe('ARCHA.30: notifications of the admin kinds', () => {
  it('a limit alert and a broadcast render in the person\'s language; a broadcast is a value notification that /stop cancels, an alert is not', async () => {
    const alert = render({ id: 1, userId: OWNER, kind: 'admin_alert', payload: { lang: 'uz', code: 'limit_hit', action: 'users.ban', actor: 102, limit: '50/3600s' } }, BASE)!;
    expect(alert.text).toBe(t('uz', 'nAdminLimit').replace('{action}', 'users.ban').replace('{actor}', '102').replace('{limit}', '50/3600s'));
    const bc = render({ id: 2, userId: 1, kind: 'broadcast', payload: { lang: 'ru', text: 'С Новым годом!' } }, BASE)!;
    expect(bc.text).toBe('С Новым годом!');
    expect(bc.buttons![0]![0]).toMatchObject({ webApp: `${BASE}/app/` });
    const done: { id: number; status: string }[] = [];
    const store: NotificationsPort = { claim: async () => [{ id: 1, userId: 1, kind: 'broadcast', payload: { text: 'hello' } }, { id: 2, userId: 1, kind: 'admin_alert', payload: { code: 'limit_hit' } }], finish: async (id, status) => { done.push({ id, status }); } };
    await createNotifier({ store, tg: new FakeTelegram(), baseUrl: BASE, isOff: async () => true }).drain();
    expect(done).toEqual([{ id: 1, status: 'cancelled' }, { id: 2, status: 'sent' }]);
  });
});

describe('ARCHA.30: the support side the API reads and answers through (internal, HMAC)', () => {
  const ring = parseKeyRing(JSON.stringify({ current: 1, keys: { 1: randomBytes(32).toString('base64') } }));
  const support = pgSupport(sql, ring);
  const tg = new FakeTelegram();
  const app = createApp({ sql, bot: createBot({ token: '123:test-token', username: USERNAME, baseUrl: BASE, ledger: new FakeLedger(), api: new FakeApi(), tg, state: pgState(sql) }), tg, hmacKey: HMAC_KEY, webhookSecret: WEBHOOK_SECRET, webhookPathSecret: PATH_SECRET, supportStaff: support, state: pgState(sql) });
  const call = (method: 'GET' | 'POST', path: string, body?: unknown, headers?: Record<string, string>) => {
    const raw = body === undefined ? '' : JSON.stringify(body);
    return app.request(path, { method, headers: headers ?? signedHeaders(HMAC_KEY, raw), ...(method === 'POST' ? { body: raw } : {}) });
  };
  let user = 0; let ticket = 0;
  beforeEach(async () => {
    await sql`delete from bot.support_messages`; await sql`delete from bot.support_tickets`;
    user = uid(); tg.sent.length = 0; tg.blocked.clear();
    await support.begin(user);
    ticket = (await support.submit(user, 'my payment is missing, order A-77'))!;
  });
  it('every route needs a valid signature (none, wrong key, stale) and answers 401 before touching the database', async () => {
    for (const [m, p, b] of [['GET', '/internal/admin/support/tickets'], ['GET', `/internal/admin/support/tickets/${ticket}`], ['POST', `/internal/admin/support/tickets/${ticket}/reply`, { text: 'x', actor: 1 }], ['POST', `/internal/admin/support/tickets/${ticket}/close`, {}], ['POST', `/internal/admin/support/tickets/${ticket}/charge`, { chargeId: 'c' }]] as const) {
      const raw = b === undefined ? '' : JSON.stringify(b);
      expect((await call(m, p, b, {})).status, `${m} ${p} unsigned`).toBe(401);
      expect((await call(m, p, b, signedHeaders('another-key-another-key-another-key-xx', raw))).status, `${m} ${p} wrong key`).toBe(401);
      expect((await call(m, p, b, signedHeaders(HMAC_KEY, raw, Date.now() - 60_000))).status, `${m} ${p} stale`).toBe(401);
    }
  });
  it('the list shows metadata only (no text) and filters by status; a bad status is 400', async () => {
    const r = await (await call('GET', '/internal/admin/support/tickets?status=open')).json() as { tickets: any[] };
    expect(r.tickets).toHaveLength(1);
    expect(r.tickets[0]).toMatchObject({ id: Number(ticket), userId: user, topic: 'payment', status: 'open', messages: 1, chargeId: null });
    expect(JSON.stringify(r)).not.toContain('A-77');
    expect(((await (await call('GET', '/internal/admin/support/tickets?status=closed')).json()) as { tickets: unknown[] }).tickets).toEqual([]);
    expect((await call('GET', '/internal/admin/support/tickets?status=weird')).status).toBe(400);
  });
  it('one ticket is returned decrypted; the database holds only ciphertext; unknown and malformed ids are 404 / 400', async () => {
    const r = await (await call('GET', `/internal/admin/support/tickets/${ticket}`)).json() as any;
    expect(r.thread).toEqual([{ author: 'user', at: expect.any(String), body: 'my payment is missing, order A-77' }]);
    expect(JSON.stringify(await sql`select * from bot.support_messages`)).not.toContain('A-77');
    expect((await call('GET', '/internal/admin/support/tickets/99999999')).status).toBe(404);
    expect((await call('GET', '/internal/admin/support/tickets/abc')).status).toBe(400);
  });
  it('a reply is stored encrypted as a staff message, marks the ticket answered and reaches the person in their language; a blocked person is not an error', async () => {
    await pgState(sql).setLang(user, 'ru');
    const r = await (await call('POST', `/internal/admin/support/tickets/${ticket}/reply`, { text: 'we refunded it', actor: 101 })).json();
    expect(r).toEqual({ sent: true });
    expect(tg.sent.at(-1)).toMatchObject({ chatId: user, text: `${t('ru', 'supportReply')}\nwe refunded it` });
    expect(JSON.stringify(await sql`select * from bot.support_messages`)).not.toContain('we refunded it');
    expect((await sql`select status from bot.support_tickets where id = ${ticket}`)[0]!.status).toBe('answered');
    const thread = await (await call('GET', `/internal/admin/support/tickets/${ticket}`)).json() as any;
    expect(thread.thread.map((m: any) => [m.author, m.body])).toEqual([['user', 'my payment is missing, order A-77'], ['staff', 'we refunded it']]);
    tg.blocked.add(user);
    expect(await (await call('POST', `/internal/admin/support/tickets/${ticket}/reply`, { text: 'one more', actor: 101 })).json()).toEqual({ sent: false });
    for (const bad of [{ text: '', actor: 1 }, { text: 'x', actor: 0 }, { text: 'x'.repeat(2001), actor: 1 }, { text: 'x', actor: 1, extra: 1 }]) expect((await call('POST', `/internal/admin/support/tickets/${ticket}/reply`, bad)).status).toBe(400);
    expect((await call('POST', '/internal/admin/support/tickets/99999999/reply', { text: 'x', actor: 1 })).status).toBe(404);
  });
  it('close and link-charge change the ticket; a charge id must look like one', async () => {
    expect(await (await call('POST', `/internal/admin/support/tickets/${ticket}/charge`, { chargeId: 'charge_77-A.b:c' })).json()).toEqual({ linked: true });
    expect((await sql`select charge_id from bot.support_tickets where id = ${ticket}`)[0]!.charge_id).toBe('charge_77-A.b:c');
    for (const bad of [{ chargeId: '' }, { chargeId: 'has space' }, { chargeId: "x'; drop table" }, { chargeId: 'a'.repeat(201) }, {}]) expect((await call('POST', `/internal/admin/support/tickets/${ticket}/charge`, bad)).status).toBe(400);
    expect(await (await call('POST', `/internal/admin/support/tickets/${ticket}/close`, {})).json()).toEqual({ closed: true });
    expect((await sql`select status from bot.support_tickets where id = ${ticket}`)[0]!.status).toBe('closed');
    expect((await call('POST', '/internal/admin/support/tickets/99999999/close', {})).status).toBe(404);
    expect((await call('POST', '/internal/admin/support/tickets/99999999/charge', { chargeId: 'c1' })).status).toBe(404);
  });
  it('without a key ring the routes do not exist', async () => {
    const bare = createApp({ sql, bot: createBot({ token: '123:t', username: USERNAME, baseUrl: BASE, ledger: new FakeLedger(), api: new FakeApi(), tg }), tg, hmacKey: HMAC_KEY, webhookSecret: WEBHOOK_SECRET, webhookPathSecret: PATH_SECRET });
    expect((await bare.request('/internal/admin/support/tickets', { method: 'GET', headers: signedHeaders(HMAC_KEY, '') })).status).toBe(404);
  });
});
