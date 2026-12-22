import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { countdownText } from '@archajon/shared';
import { t, POINT_COSTS, LETTER_UNLOCK_STARS, LANGS, type Lang } from '@archajon/shared';
import { memoryDrafts, pgDrafts } from '../src/drafts.js';
import { httpApi } from '../src/http-ports.js';
import { PAGE_ROWS } from '../src/pager.js';
import { countdown, dateIn, homeView, inboxView, sentView, whenIn } from '../src/letters.js';
import { render } from '../src/notifier.js';
import type { InboxLetter, LettersStatus, SentLetter } from '../src/ports.js';
import { BASE, U, connect, msg, setup, uid } from './helpers.js';

// ARCHA.63: the wishes box in the chat. The clock is fixed: 5 days and 7 hours before the box opens (2026-12-31T19:00Z = 2027-01-01 00:00 in Tashkent).
const NOW = new Date('2026-12-26T12:00:00Z');
const OPENS = '2026-12-31T19:00:00.000Z';
const h = setup({ lang: 'uz', now: NOW });
afterAll(async () => { await h.sql.end(); });
const me = { ...U, id: 7_700_001 };
const lang = 'uz' as Lang;
const T = (k: Parameters<typeof t>[1], v: Record<string, string | number> = {}) => t(lang, k).replace(/\{(\w+)\}/g, (m, x: string) => (x in v ? String(v[x]) : m));
const last = () => h.tg.sent.at(-1)!;
const lastEdit = () => h.tg.textEdits.at(-1)!;
const toast = () => h.tg.callbacks.at(-1)?.text;
const press = (data: string, from = me, chat: 'private' | 'group' = 'private') =>
  h.deliver({ update_id: uid(), callback_query: { id: `cb${uid()}`, from, chat_instance: 'x', data, message: { ...msg('/maktub', { from, chat }).message, message_id: 55 } } });
const say = (text: string, from = me) => h.deliver(msg(text, { from }));

const status = (o: Partial<LettersStatus> = {}): LettersStatus => ({ ...h.api.lettersStatus, ...o });
const closed = (id: number, o: Partial<Extract<InboxLetter, { opened: false }>> = {}): InboxLetter => ({ id, opened: false, hintLetter: 'Z', hintWords: [], createdAt: '2026-12-20T10:00:00.000Z', opensAt: OPENS, self: false, blocked: false, ...o });
const opened = (id: number, o: Partial<Extract<InboxLetter, { opened: true }>> = {}): InboxLetter => ({ id, opened: true, body: `body ${id}`, authorName: 'Zafar', hintLetter: 'Z', createdAt: '2026-12-20T10:00:00.000Z', self: false, blocked: false, ...o });
const sentL = (id: number, o: Partial<SentLetter> = {}): SentLetter => ({ id, treeId: 'tree-x', recipientName: 'Madina', self: false, body: `my letter ${id}`, createdAt: '2026-12-20T10:00:00.000Z', opensAt: OPENS, status: 'sealed', openedByOwner: false, canDelete: true, ...o });

// decision 55a over every test of this file: nothing the bot sent or rewrote in the chat is without a button
afterEach(() => {
  expect(h.tg.sent.filter((s) => (s.buttons ?? []).flat().length === 0).map((s) => s.text.slice(0, 60)), 'messages without a button').toEqual([]);
  expect(h.tg.textEdits.filter((s) => s.buttons.flat().length === 0).map((s) => s.text.slice(0, 60)), 'edits without a button').toEqual([]);
});
beforeEach(async () => {
  h.tg.sent.length = 0; h.tg.textEdits.length = 0; h.tg.callbacks.length = 0;
  Object.assign(h.api, { lettersInbox: [], lettersSent: [], lettersTargets: [], lettersError: null, lettersCalls: [], invoiceFail: false, fail: false, greetingLookOnFlag: false });
  h.api.lettersStatus = status({ hasTree: true, state: 'none', total: 0, opened: 0, closed: 0, treeId: 'tree-own', opensAt: OPENS, latestHint: null });
  await h.sql`delete from bot.user_state where user_id = ${me.id}`;
});

describe('M2: /maktub is the status message', () => {
  it('empty box: the text, the days and hours to New Year (and the date), what is left today, the buttons', async () => {
    await say('/maktub');
    expect(last().chatId).toBe(me.id);
    expect(last().text).toBe([T('ltHead'), '', T('ltStateNone'), T('ltCountdown', { cd: countdownText('uz', { d: 5, h: 7, m: 0, s: 0 }), date: '2027-01-01' }), '', T('ltHowTo'), '', T('ltLeft', { n: 20 })].join('\n'));
    expect(last().buttons).toEqual([
      [{ text: T('btnLtInbox'), callbackData: 'lt:in:0' }, { text: T('btnLtWrite'), callbackData: 'lt:w' }],
      [{ text: T('btnLtSent'), callbackData: 'lt:s:0' }, { text: T('btnLtShare'), switchInline: '' }],
      [{ text: T('btnLkNew'), callbackData: 'lk:new' }, { text: T('btnLkMine'), callbackData: 'lk:l:0' }],
      [{ text: T('btnGrNew'), callbackData: 'tb:k' }],
      [{ text: T('btnBack'), callbackData: 'how:back' }],
    ]);
  });
  it('some letters, all closed: the count and the newest hint (first letter and the words that have come out)', async () => {
    h.api.lettersStatus = status({ state: 'waiting', total: 3, closed: 3, latestHint: { letter: 'S', words: ['kitob', 'orzu'] } });
    await say('/maktub');
    expect(last().text).toContain(T('ltStateWaiting', { n: 3 }));
    expect(last().text).toContain(T('ltHintLine', { hint: 'S… · kitob · orzu' }));
    expect(last().text).toContain('⏳');
  });
  it('a hint with no letter (hidden name) shows only the words; no hint at all shows no hint line', async () => {
    h.api.lettersStatus = status({ state: 'waiting', total: 1, closed: 1, latestHint: { letter: null, words: ['kitob'] } });
    await say('/maktub');
    expect(last().text).toContain(T('ltHintLine', { hint: 'kitob' }));
    h.api.lettersStatus = status({ state: 'waiting', total: 1, closed: 1, latestHint: { letter: null, words: [] } });
    await say('/maktub');
    expect(last().text).not.toContain('💡');
  });
  it('opening day and opened: no countdown, the counts', async () => {
    h.api.lettersStatus = status({ state: 'openingDay', total: 4, opened: 4 });
    await say('/maktub');
    expect(last().text).toContain(T('ltStateOpening', { n: 4 }));
    expect(last().text).not.toContain('⏳');
    h.api.lettersStatus = status({ state: 'opened', total: 4, opened: 3, closed: 1 });
    await say('/maktub');
    expect(last().text).toContain(T('ltStateOpened', { n: 4, o: 3 }));
  });
  it('no tree (or no account): the home of letters by link, no "make a tree first" gate', async () => {
    h.api.lettersStatus = status({ hasTree: false, state: 'none', treeId: null });
    await say('/maktub');
    expect(last().text).toBe("💌 Maktublar\n\nDo'stingga Yangi yil maktubi yoz: ismingni ko'rsatasan yoki anonim qoldirasan. Havolani do'stingga yuborasan — uni birinchi ochgan do'sting maktubni oladi (havola bir marta ishlaydi). Konvert 1-yanvar 00:00 da ochiladi.\n\n🎄 Archang bo'lsa, do'stlaring senga ham anonim maktub yoza oladi.\n\n✍️ Bugun yana 20 ta maktub yoza olasan.");
    // decision 79: four rows in order; the Mini App button is the same kind as the other "make a tree" buttons
    const rows = last().buttons!;
    expect(rows).toHaveLength(5);
    expect(rows[0]).toEqual([{ text: T('btnLkWrite'), callbackData: 'lk:new' }]);
    expect(rows[1]).toEqual([{ text: T('btnGrNew'), callbackData: 'tb:k' }]);   // ideas 16-18: the greeting is the second row
    expect(rows[2]).toEqual([{ text: T('btnLkMineList'), callbackData: 'lk:l:0' }]);
    expect(rows[3]).toEqual([{ text: T('btnMakeTree'), webApp: expect.any(String), style: 'primary' }]);
    expect(rows[4]).toEqual([{ text: T('btnBack'), callbackData: 'how:back' }]);
    h.api.lettersError = { code: 'NO_ACCOUNT', status: 404 };
    await say('/maktub');
    expect(last().text).toBe(T('lkHome', { left: T('ltLeft', { n: 20 }) }));
  });
  it('an API outage is a short temporary-error message, never a stack or a code', async () => {
    h.api.fail = true;
    await say('/maktub');
    expect(last().text).toBe(T('tempError'));
  });
  it('in a group /maktub still points to the Mini App', async () => {
    await h.deliver(msg('/maktub', { chat: 'group', from: me }));
    expect(last().text).toBe(T('maktub'));
    expect(JSON.stringify(last().buttons)).toContain('https://t.me/archajon_test_bot');   // in a group the button leads to the bot
    expect(h.api.lettersCalls).toEqual([]);
  });
  it('the ARCHA.57 menu button rewrites the first message into the box, "Orqaga" brings the first message back', async () => {
    await press('lt:home');
    expect(lastEdit().text).toContain(T('ltHead'));
    expect(lastEdit().chatId).toBe(me.id);
    expect(h.tg.sent).toHaveLength(0);   // edited in place, no new message
    await press('how:back');
    expect(lastEdit().text).not.toContain(T('ltHead'));
  });
  it('the numbers shown follow the state in every language (no placeholder is left in the text)', () => {
    const s = status({ state: 'waiting', total: 2, closed: 2, latestHint: { letter: 'A', words: ['x'] } });
    for (const l of LANGS) {
      const v = homeView(l, s, NOW, 'Asia/Tashkent');
      expect(v.text, l).not.toMatch(/\{\w+\}/);
      expect(v.text, l).toContain('5');
    }
  });
});

describe('M1: the incoming list', () => {
  it('numbered from the oldest, newest first; closed show only the hint and the date; opened show author and text; blocked are marked', async () => {
    h.api.lettersInbox = [opened(1, { authorName: 'Ali' }), closed(2, { hintLetter: 'S', hintWords: ['kitob'] }), closed(3, { blocked: true }), opened(4, { authorName: null, self: false })];
    await press('lt:in:0');
    const e = lastEdit();
    expect(e.text).toContain(T('ltInboxHead', { n: 4 }));
    expect(e.text.indexOf('№4')).toBeLessThan(e.text.indexOf('№1'));
    expect(e.text).toContain('🔒 №2 · S… · kitob · 2027-01-01');
    expect(e.text).toContain('🔒 №3 · Z… · 2027-01-01 🚫');
    expect(e.text).toContain('📩 №1 · Ali:\nbody 1');
    expect(e.text).toContain(`📩 №4 · ${T('ltAnon')}:`);
    const flat = e.buttons.flat().map((b) => ('callbackData' in b ? b.callbackData : ''));
    expect(flat).toEqual(expect.arrayContaining(['lt:o:2:0', 'lt:b:2:1:0', 'lt:b:3:0:0', 'lt:b:1:1:0', 'lt:oa:0', 'lt:home']));
    expect(flat).not.toContain('lt:o:1:0');   // an opened letter cannot be opened again
  });
  it('empty box; a letter to oneself has no buttons and shows "to myself"; pages of 10 (decision 55c)', async () => {
    await press('lt:in:0');
    expect(lastEdit().text).toContain(T('ltInboxEmpty'));
    h.api.lettersInbox = Array.from({ length: PAGE_ROWS + 2 }, (_, i) => closed(i + 1));
    h.api.lettersInbox.push(closed(99, { self: true, opensAt: '2027-12-31T19:00:00.000Z' }));
    await press('lt:in:0');
    expect(lastEdit().text).toContain(`🔒 №${PAGE_ROWS + 3} · ${T('ltSelfName')} · 2028-01-01`);
    expect(lastEdit().text).not.toContain('№3 ');   // 13 letters: №13..№4 on the first page, №3..№1 on the second
    expect(JSON.stringify(lastEdit().buttons)).toContain('lt:in:1');   // next page
    expect(JSON.stringify(lastEdit().buttons)).not.toContain('lt:o:99');
    await press('lt:in:1');
    expect(lastEdit().text).toContain('№1 ');
    expect(JSON.stringify(lastEdit().buttons)).toContain('lt:in:0');
    await press('lt:in:99');   // a page past the end is the last page
    expect(lastEdit().text).toContain('№1 ');
  });
  it('a message that cannot be edited is answered with a new one', async () => {
    h.tg.editable = false;
    try { await press('lt:in:0'); } finally { h.tg.editable = true; }
    expect(last().text).toContain(T('ltInboxHead', { n: 0 }));
  });
});

describe('M9: opening early', () => {
  it('one letter: asks first, offers points (3) and Stars (15, an invoice link); paying with points opens it and shows the list again', async () => {
    h.api.lettersInbox = [closed(5), closed(6)];
    await press('lt:o:6:0');
    expect(lastEdit().text).toBe(T('ltOpenOne', { k: 2, pts: POINT_COSTS.letter_unlock, stars: LETTER_UNLOCK_STARS.one }));
    expect(lastEdit().buttons).toEqual([
      [{ text: T('btnLtOpenPts', { n: 3 }), callbackData: 'lt:op:6:0' }],
      [{ text: T('btnLtOpenStars', { n: 15 }), url: 'https://t.me/$one6' }],
      [{ text: T('btnBack'), callbackData: 'lt:in:0' }],
    ]);
    expect(h.api.lettersCalls.some((c) => c.op === 'unlock')).toBe(false);   // nothing is spent by asking
    await press('lt:op:6:0');
    expect(h.api.lettersCalls.find((c) => c.op === 'unlock')).toMatchObject({ userId: me.id, args: [6] });
    expect(toast()).toBe(T('ltOpenedOne'));
  });
  it('the whole box: 10 points or 39 Stars', async () => {
    h.api.lettersInbox = [closed(5), closed(6), opened(7)];
    await press('lt:oa:0');
    expect(lastEdit().text).toBe(T('ltOpenAll', { n: 2, pts: POINT_COSTS.letters_unlock_all, stars: LETTER_UNLOCK_STARS.all }));
    expect(lastEdit().buttons[1]).toEqual([{ text: T('btnLtOpenStars', { n: 39 }), url: 'https://t.me/$all' }]);
    await press('lt:oap:0');
    expect(h.api.lettersCalls.some((c) => c.op === 'unlockAll')).toBe(true);
    expect(toast()).toBe(T('ltOpenedAll', { n: 2 }));
  });
  it('not enough points: a clear toast and nothing changes; an invoice that cannot be made leaves only the points button', async () => {
    h.api.lettersInbox = [closed(5), closed(6)];
    h.api.lettersError = { code: 'INSUFFICIENT_POINTS' };
    await press('lt:op:5:0');
    expect(toast()).toBe(T('ltNoPoints'));
    h.api.invoiceFail = true;
    await press('lt:o:5:0');
    expect(lastEdit().buttons).toEqual([[{ text: T('btnLtOpenPts', { n: 3 }), callbackData: 'lt:op:5:0' }], [{ text: T('btnBack'), callbackData: 'lt:in:0' }]]);
    await press('lt:oa:0');
    expect(lastEdit().buttons).toHaveLength(2);
  });
  it('the other refusals each have their own text; anything else is the temporary error', async () => {
    for (const [code, key] of [['ALREADY_OPEN', 'errAlreadyOpen'], ['NOTHING_TO_OPEN', 'errNothingToOpen'], ['SELF_SEALED', 'errSelfSealed'], ['PAYMENT_UNAVAILABLE', 'tempError']] as const) {
      h.api.lettersError = { code };
      await press('lt:op:5:0');
      expect(toast(), code).toBe(T(key));
    }
  });
});

describe('M4: blocking an author from the list', () => {
  it('blocks, then the same button lifts it', async () => {
    h.api.lettersInbox = [closed(5)];
    await press('lt:b:5:1:0');
    expect(h.api.lettersCalls.find((c) => c.op === 'block')).toMatchObject({ args: [5, true] });
    expect(toast()).toBe(T('ltBlockedDone'));
    await press('lt:b:5:0:0');
    expect(h.api.lettersCalls.filter((c) => c.op === 'block').at(-1)).toMatchObject({ args: [5, false] });
    expect(toast()).toBe(T('ltUnblockedDone'));
  });
});

describe('M6: the sent list', () => {
  it('recipient, date, status (sealed with its date / opened / opened early by the owner), the text, delete buttons only where allowed', async () => {
    h.api.lettersSent = [
      sentL(9, { recipientName: null, self: true, canDelete: false, opensAt: '2027-12-31T19:00:00.000Z' }),
      sentL(8, { status: 'opened', openedByOwner: true, canDelete: false }),
      sentL(7, { status: 'opened', canDelete: false }),
      sentL(6, { body: 'x'.repeat(200) }),
    ];
    await press('lt:s:0');
    const e = lastEdit();
    expect(e.text).toContain(T('ltSentHead', { n: 4 }));
    expect(e.text).toContain(`№4 → ${T('ltSelfName')} · 2026-12-20\n${T('ltStSealed', { date: '2028-01-01' })}`);
    expect(e.text).toContain(`№3 → Madina · 2026-12-20\n${T('ltStOwner')}`);
    expect(e.text).toContain(`№2 → Madina · 2026-12-20\n${T('ltStOpened')}`);
    expect(e.text).toContain(`«${'x'.repeat(60)}…»`);   // long text is cut in the list
    expect(e.buttons[0]).toEqual([{ text: T('btnLtDelete', { k: 1 }), callbackData: 'lt:d:6:0' }]);
  });
  it('anonymous recipient shows the hidden label; the list is empty for a new person', async () => {
    h.api.lettersSent = [sentL(1, { recipientName: null })];
    await press('lt:s:0');
    expect(lastEdit().text).toContain(`→ ${T('ltAnon')} ·`);
    h.api.lettersSent = [];
    await press('lt:s:0');
    expect(lastEdit().text).toContain(T('ltSentEmpty'));
  });
  it('deleting asks first, then removes and shows the list again', async () => {
    h.api.lettersSent = [sentL(1), sentL(2)];
    await press('lt:d:1:0');
    expect(lastEdit().text).toBe(T('ltDeleteAsk', { k: 2 }));
    expect(h.api.lettersCalls.some((c) => c.op === 'remove')).toBe(false);
    await press('lt:dy:1:0');
    expect(h.api.lettersCalls.find((c) => c.op === 'remove')).toMatchObject({ args: [1] });
    expect(toast()).toBe(T('ltDeleted'));
  });
  it('pages of 10 with the oldest at the end (decision 55c)', async () => {
    h.api.lettersSent = Array.from({ length: 12 }, (_, i) => sentL(100 - i));
    await press('lt:s:1');
    expect(lastEdit().text).toContain('№2 → ');
    expect(lastEdit().text).not.toContain('№3 → ');   // №12..№3 are on the first page
    expect(JSON.stringify(lastEdit().buttons)).toContain('lt:s:0');
  });
});

describe('M1/M4: writing a letter in the chat', () => {
  it('"Kimga yozamiz?": the people who played with me, then myself, then back; none = the hint text', async () => {
    h.api.lettersTargets = [{ treeId: 'tree-a', name: 'Madina' }, { treeId: 'tree-b', name: null }];
    await press('lt:w');
    expect(lastEdit().text).toBe(T('ltWhoHead'));
    expect(lastEdit().buttons).toEqual([
      [{ text: 'Madina', callbackData: 'lt:w:tree-a' }], [{ text: T('ltAnon'), callbackData: 'lt:w:tree-b' }],
      [{ text: T('btnLtSelf'), callbackData: 'lt:w:self' }], [{ text: T('btnBack'), callbackData: 'lt:home' }],
    ]);
    h.api.lettersTargets = [];
    await press('lt:w');
    expect(lastEdit().text).toContain(T('ltWhoEmpty'));
    h.api.lettersStatus = status({ hasTree: false, treeId: null });
    await press('lt:w');
    expect(lastEdit().text).toBe(T('ltNoTree'));
  });
  it('the whole way: choose, send the text, see the preview, seal; the API gets the tree, the text and self=false', async () => {
    h.api.lettersTargets = [{ treeId: 'tree-a', name: 'Madina' }];
    await press('lt:w:tree-a');
    expect(lastEdit().text).toBe(T('ltAsk', { name: 'Madina', nameGa: 'Madinaga', left: T('ltLeft', { n: 20 }) }));
    expect(lastEdit().text).toContain('3');   // the early words are announced to the author before writing
    await say('  Yangi yil muborak!  ');
    expect(last().text).toBe(T('ltPreview', { text: 'Yangi yil muborak!', name: 'Madina', nameGa: 'Madinaga' }));
    expect(last().buttons).toEqual([[{ text: T('btnLtSeal'), callbackData: 'lt:seal' }, { text: T('btnLtCancel'), callbackData: 'lt:x' }]]);
    await say('Yangi yil muborak, Madina!');   // a second text replaces the first
    await press('lt:seal');
    expect(h.api.lettersCalls.find((c) => c.op === 'write')).toMatchObject({ userId: me.id, args: ['tree-a', 'Yangi yil muborak, Madina!', false] });
    expect(lastEdit().text).toBe(`${T('ltSealed', { date: '2027-01-01' })}\n\n${T('ltLeft', { n: 19 })}`);
    expect(await pgDrafts(h.sql).get(me.id)).toBeNull();   // the draft is gone
    await say('hello');   // plain text with no draft is not a letter
    expect(h.api.lettersCalls.filter((c) => c.op === 'write')).toHaveLength(1);
  });
  it('a letter to myself goes to my own tree with self=true and says when it opens (one year on)', async () => {
    await press('lt:w:self');
    expect(lastEdit().text).toBe(T('ltAskSelf', { date: '2028-01-01', left: T('ltLeft', { n: 20 }) }));
    await say('Dear me');
    await press('lt:seal');
    expect(h.api.lettersCalls.find((c) => c.op === 'write')).toMatchObject({ args: ['tree-own', 'Dear me', true] });
    expect(lastEdit().text).toContain(T('ltSealed', { date: '2028-01-01' }));
  });
  it('a letter to myself with no tree is refused kindly', async () => {
    await press('lt:w:self');
    await say('x');
    h.api.lettersStatus = status({ hasTree: true, treeId: null });
    await press('lt:seal');
    expect(lastEdit().text).toBe(T('ltNoTree'));
  });
  it('500 characters fit, 501 do not (the draft stays and the person may try again); emoji count as one', async () => {
    await press('lt:w:tree-a');
    await say('x'.repeat(501));
    expect(last().text).toBe(T('ltTooLong'));
    await say('💌'.repeat(500));
    expect(last().text).toContain('💌');
    expect((await pgDrafts(h.sql).get(me.id))?.text).toBe('💌'.repeat(500));
  });
  it('seal with no text, or after the draft expired: the old message becomes "this button expired" + the Mini App button (decision 55b)', async () => {
    await press('lt:seal');
    expect(lastEdit().text).toBe(T('uiStaleButton'));
    expect(lastEdit().buttons.flat().map((b) => ('webApp' in b ? 'webApp' : '?'))).toEqual(['webApp']);
    expect(h.tg.callbacks.at(-1)).toBeDefined();   // and the press is answered
    await press('lt:w:tree-a');
    await press('lt:seal');   // chose, but wrote nothing
    expect(lastEdit().text).toBe(T('uiStaleButton'));
    expect(h.api.lettersCalls.some((c) => c.op === 'write')).toBe(false);
  });
  it('cancelling (button or /cancel) drops the draft', async () => {
    await press('lt:w:tree-a'); await say('draft');
    await press('lt:x');
    expect(lastEdit().text).toBe(T('ltCancelled'));
    expect(await pgDrafts(h.sql).get(me.id)).toBeNull();
    await press('lt:w:tree-a');
    await say('/cancel');
    expect(last().text).toBe(T('ltCancelled'));
    expect(await pgDrafts(h.sql).get(me.id)).toBeNull();
    await say('/cancel');   // nothing to cancel: the ordinary answer
    expect(last().text).toBe(T('unknown'));
  });
  it('a command while writing is a command, not the letter', async () => {
    await press('lt:w:tree-a');
    await say('/help');
    expect(last().text).toBe(T('help'));
    expect((await pgDrafts(h.sql).get(me.id))?.text).toBeNull();
  });
  it('limits: no slot left stops before writing (when it resets, in my zone); the server refusals at the end explain themselves', async () => {
    h.api.lettersStatus = status({ limits: { dailyLimit: 20, usedToday: 20, remaining: 0, perTree: 3, resetsAt: '2026-12-26T19:00:00.000Z', pro: false } });
    await press('lt:w:tree-a');
    expect(lastEdit().text).toBe(T('ltLimitDay', { n: 20, when: '27.12 00:00' }));
    expect(await pgDrafts(h.sql).get(me.id)).toBeNull();
    h.api.lettersStatus = status({ limits: { dailyLimit: 20, usedToday: 0, remaining: 20, perTree: 3, resetsAt: '2026-06-02T00:00:00+05:00', pro: false } });
    for (const [code, expected] of [['LETTER_LIMIT_DAY', T('ltLimitDay', { n: 20, when: '02.06 00:00' })], ['LETTER_LIMIT_TREE', T('ltLimitTree', { n: 3, when: '02.06 00:00' })], ['BLOCKED', T('errLetterBlocked')]] as const) {
      await press('lt:w:tree-a'); await say('hi');
      h.api.lettersError = { code, status: code === 'BLOCKED' ? 403 : 429 };
      await press('lt:seal');
      expect(lastEdit().text, code).toBe(expected);
      expect(await pgDrafts(h.sql).get(me.id), code).toBeNull();
    }
  });
  it('a hiccup keeps the draft so "Muhrlash" can simply be pressed again', async () => {
    await press('lt:w:tree-a'); await say('keep me');
    h.api.lettersError = { code: 'PAYMENT_UNAVAILABLE', status: 502 };
    await press('lt:seal');
    expect(toast()).toBe(T('tempError'));
    expect((await pgDrafts(h.sql).get(me.id))?.text).toBe('keep me');
    await press('lt:seal');
    expect(lastEdit().text).toContain(T('ltSealed', { date: '2027-01-01' }));
  });
  it('the box buttons are ignored outside a private chat (and still answered)', async () => {
    await press('lt:in:0', me, 'group');
    expect(h.api.lettersCalls).toEqual([]);
    expect(h.tg.callbacks).toHaveLength(1);
    await h.deliver(msg('text in a group', { chat: 'group', from: me }));
    expect(h.api.lettersCalls).toEqual([]);
  });
});

describe('the draft store', () => {
  it('pgDrafts keeps the /stop switch, expires after 30 minutes, and a support step replaces the draft', async () => {
    const s = pgDrafts(h.sql);
    await h.sql`insert into bot.user_state(user_id, data) values (${me.id}, '{"notifyOff": true}')`;
    await s.begin(me.id, 'tree-a', 'Madina');
    await s.setText(me.id, 'hello');
    expect(await s.get(me.id)).toEqual({ target: 'tree-a', name: 'Madina', text: 'hello' });
    expect((await h.sql`select data ->> 'notifyOff' as off from bot.user_state where user_id = ${me.id}`)[0]!.off).toBe('true');
    await s.begin(me.id, 'self', 'me');   // a new draft starts without the old text
    expect(await s.get(me.id)).toEqual({ target: 'self', name: 'me', text: null });
    await h.sql`update bot.user_state set updated_at = now() - interval '31 minutes' where user_id = ${me.id}`;
    expect(await s.get(me.id)).toBeNull();
    await s.begin(me.id, 'tree-a', 'x');
    await h.sql`update bot.user_state set step = 'support:feedback' where user_id = ${me.id}`;
    expect(await s.get(me.id)).toBeNull();
    expect(await s.clear(me.id)).toBe(false);   // a support step is not ours to clear
    await s.begin(me.id, 'tree-a', 'x');
    expect(await s.clear(me.id)).toBe(true);
    expect((await h.sql`select data ->> 'notifyOff' as off from bot.user_state where user_id = ${me.id}`)[0]!.off).toBe('true');
  });
  it('memoryDrafts behaves the same', async () => {
    let t0 = 0;
    const s = memoryDrafts(() => t0);
    await s.begin(1, 'tree-a', 'Madina');
    await s.setText(1, 'hi');
    expect(await s.get(1)).toEqual({ target: 'tree-a', name: 'Madina', text: 'hi' });
    t0 = 31 * 60_000;
    expect(await s.get(1)).toBeNull();
    await s.setText(1, 'late');   // an expired draft is not revived
    expect(await s.get(1)).toBeNull();
    expect(await s.clear(1)).toBe(false);
    await s.begin(2, 'self', 'me');
    expect(await s.clear(2)).toBe(true);
  });
});

describe('the views and helpers', () => {
  it('dateIn / whenIn use the person\'s zone (an unknown zone is Tashkent); countdown never goes below zero', () => {
    expect(dateIn(OPENS, 'Asia/Tashkent')).toBe('2027-01-01');
    expect(dateIn(OPENS, 'America/New_York')).toBe('2026-12-31');
    expect(dateIn(OPENS, 'not/azone')).toBe('2027-01-01');
    expect(dateIn(OPENS, null)).toBe('2027-01-01');
    expect(whenIn('2026-12-26T19:00:00.000Z', 'Asia/Tashkent')).toBe('27.12 00:00');
    expect(countdown(OPENS, NOW)).toEqual({ d: 5, h: 7 });
    expect(countdown(OPENS, new Date('2027-02-01T00:00:00Z'))).toEqual({ d: 0, h: 0 });
  });
  it('every view renders in all seven languages with no placeholder left', () => {
    for (const l of LANGS) {
      const texts = [
        inboxView(l, [closed(1, { hintWords: ['kitob'] }), opened(2), closed(3, { self: true })], 'Asia/Tashkent', 0).text,
        sentView(l, [sentL(1), sentL(2, { status: 'opened', openedByOwner: true }), sentL(3, { self: true })], 'Asia/Tashkent', 0).text,
        inboxView(l, [], null, 0).text, sentView(l, [], null, 0).text,
      ];
      for (const x of texts) expect(x, l).not.toMatch(/\{\w+\}/);
    }
  });
});

describe('the HTTP adapter of the letters door', () => {
  const api = (fn: (url: string, init: RequestInit) => Response) => httpApi('http://api.test', 'k'.repeat(40), (async (u: string, i: RequestInit) => fn(u, i)) as unknown as typeof fetch).letters;
  const ok = (j: unknown) => new Response(JSON.stringify(j), { status: 200 });
  it('signs one POST per op to the person\'s path, and sends exactly the fields the API expects', async () => {
    const calls: { url: string; body: unknown; sig: string | null }[] = [];
    const l = api((url, init) => {
      calls.push({ url, body: JSON.parse(String(init.body)), sig: new Headers(init.headers).get('x-internal-signature') });
      const op = (calls.at(-1)!.body as { op: string }).op;
      return ok(op === 'status' ? { hasTree: false, state: 'none', total: 0, opened: 0, closed: 0, treeId: null, opensAt: null, selfOpensAt: null, latestHint: null, limits: { dailyLimit: 20, usedToday: 0, remaining: 20, perTree: 3, resetsAt: OPENS, pro: false } }
        : op === 'inbox' ? { letters: [{ id: 1, opened: false, hintLetter: 'A', hintWords: [], createdAt: OPENS, opensAt: OPENS, self: false, blocked: false }] }
        : op === 'sent' ? { letters: [] } : op === 'targets' ? { targets: [{ treeId: 't', name: null }], ownTreeId: null }
        : op === 'write' ? { id: 1, opensAt: OPENS, self: true, remaining: 3 } : op === 'unlock' ? { opened: true, charged: 3 }
        : op === 'unlockAll' ? { opened: 2, charged: 10 } : op === 'invoice' ? { link: 'https://t.me/$x', stars: 15 } : { blocked: true });
    });
    expect((await l.status(5)).hasTree).toBe(false);
    expect(await l.inbox(5)).toHaveLength(1);
    expect(await l.sent(5)).toEqual([]);
    expect((await l.targets(5)).targets).toHaveLength(1);
    expect((await l.write(5, 'tree', 'hi', true)).remaining).toBe(3);
    await l.write(5, 'tree', 'hi', false);
    expect(await l.unlock(5, 9)).toEqual({ opened: true, charged: 3 });
    expect(await l.unlockAll(5)).toEqual({ opened: 2, charged: 10 });
    expect(await l.invoice(5, 9)).toEqual({ link: 'https://t.me/$x', stars: 15 });
    await l.invoice(5, null);
    await l.block(5, 9, true);
    await l.remove(5, 9);
    expect(calls.every((c) => c.url === 'http://api.test/internal/users/5/letters' && /^[0-9a-f]{64}$/.test(c.sig ?? ''))).toBe(true);
    expect(calls.map((c) => c.body)).toEqual([
      { op: 'status' }, { op: 'inbox' }, { op: 'sent' }, { op: 'targets' }, { op: 'write', treeId: 'tree', body: 'hi', self: true }, { op: 'write', treeId: 'tree', body: 'hi' },
      { op: 'unlock', letterId: 9 }, { op: 'unlockAll' }, { op: 'invoice', letterId: 9 }, { op: 'invoice' }, { op: 'block', letterId: 9, on: true }, { op: 'delete', letterId: 9 },
    ]);
  });
  it('a refusal becomes a LettersError with the API word; a body that is not JSON becomes ERROR; a wrong answer shape is rejected', async () => {
    const refuse = api(() => new Response(JSON.stringify({ error: 'LETTER_LIMIT_DAY' }), { status: 429 }));
    await expect(refuse.write(5, 't', 'x', false)).rejects.toMatchObject({ name: 'LettersError', status: 429, code: 'LETTER_LIMIT_DAY' });
    const junk = api(() => new Response('<html>', { status: 502 }));
    await expect(junk.status(5)).rejects.toMatchObject({ status: 502, code: 'ERROR' });
    const noWord = api(() => new Response(JSON.stringify({ error: 5 }), { status: 400 }));
    await expect(noWord.status(5)).rejects.toMatchObject({ code: 'ERROR' });
    await expect(api(() => ok({ nope: true })).inbox(5)).rejects.toThrow();
  });
});

describe('M3: the letter_received push', () => {
  it('shows only the first letter of the hint, in every language, with the inbox button; a hidden author gives no hint', () => {
    for (const l of LANGS) {
      const r = render({ id: 1, userId: 1, kind: 'letter_received', payload: { hint: 'Zafar', lang: l } }, BASE)!;
      expect(r.text, l).toContain('Z…');
      expect(r.text, l).not.toContain('Zafar');
      expect(r.buttons, l).toEqual([[{ text: t(l, 'btnLtInbox'), callbackData: 'lt:in:0', style: 'primary' }]]);
      const hidden = render({ id: 1, userId: 1, kind: 'letter_received', payload: { hint: null, lang: l } }, BASE)!;
      expect(hidden.text, l).toBe(t(l, 'nLetterReceivedHidden'));
      expect(render({ id: 1, userId: 1, kind: 'letter_received', payload: { hint: '', lang: l } }, BASE)!.text, l).toBe(t(l, 'nLetterReceivedHidden'));
    }
  });
  it('a body or an author smuggled into the payload never reaches the text', () => {
    const r = render({ id: 1, userId: 1, kind: 'letter_received', payload: { hint: 'S', body: 'SECRET-BODY', authorName: 'Ali', lang: 'en' } }, BASE)!;
    expect(JSON.stringify(r)).not.toMatch(/SECRET|Ali/);
  });
});

describe('greetings are found by a tree owner (the phone test of 2026-12-21)', () => {
  const callbacks = (rows: unknown) => (rows as { callbackData?: string }[][]).flat().map((b) => b.callbackData);
  it('the box of a tree owner has the greeting button (tb:k)', async () => {
    await say('/maktub');
    expect(callbacks(last().buttons)).toContain('tb:k');
  });
  it('the "Havola maktublari" list of a tree owner, empty, has the greeting button', async () => {
    await say('/maktub');
    await press('lk:l:0');
    expect(callbacks(last().buttons)).toContain('tb:k');
  });
});

describe('the greeting runs from the box to the link through the whole bot (2026-12-21: two modules shared gr:)', () => {
  it('tb:k opens the kind screen; the name, the texts, the when, and the link follow; nothing answers "eskirgan"', async () => {
    await say('/maktub');
    await press('tb:k');
    expect(lastEdit().text).toBe(T('grKindAsk'));
    expect(toast()).not.toBe(T('uiStaleButton'));
    await press('tb:n:friend');
    expect(lastEdit().text).toContain("Do'stim");   // the pre-filled name is shown on the name step
    await press('tb:t:friend');
    expect(lastEdit().text).toContain(T('grTextAsk'));
    await press('tb:x:friend:0');
    expect(lastEdit().text).toBe(T('grWhenAsk'));
    await press('tb:w:friend:now');
    expect(lastEdit().text).toContain('AbCdEfGhIjKlMnOp');
    expect(toast()).not.toBe(T('uiStaleButton'));
  });
});

describe('greeting look step (ARCHA.64 PR 1): behind the greeting_look switch', () => {
  const lastCreate = () => h.api.lettersCalls.filter((c) => c.op === 'linkCreate').at(-1)!;
  const greetingSent = () => (lastCreate().args[3] as { look?: string }) ;
  it('switch off (the default): no look step, the greeting is made with the default look', async () => {
    await say('/maktub');
    await press('tb:k');
    await press('tb:n:friend');
    await press('tb:t:friend');
    await press('tb:x:friend:0');
    expect(lastEdit().text).toBe(T('grWhenAsk'));
    expect(lastEdit().buttons.flat().map((b) => (b as { callbackData: string }).callbackData)).not.toContain('tb:l:friend:night');
    await press('tb:w:friend:now');
    expect(greetingSent().look).toBeUndefined();
  });
  it('switch on: the look step comes between the text and the when-step; the chosen look is sent with the greeting', async () => {
    h.api.greetingLookOnFlag = true;
    await say('/maktub');
    await press('tb:k');
    await press('tb:n:friend');
    await press('tb:t:friend');
    await press('tb:x:friend:0');
    expect(h.tg.albums.at(-1)!.map((p) => p.caption)).toEqual([T('grLook_night'), T('grLook_real'), T('grLook_aurora')]);   // the three previews, one album, named
    expect(last().text).toBe([T('grLookAsk'), '1) ' + T('grLook_night'), '2) ' + T('grLook_real'), '3) ' + T('grLook_aurora')].join('\n'));   // the names, in the album's order
    expect(last().buttons!.flat().map((b) => (b as { callbackData: string }).callbackData)).toEqual(['tb:l:friend:night', 'tb:l:friend:real', 'tb:l:friend:aurora', 'lt:x']);
    await press('tb:l:friend:real');
    expect(lastEdit().text).toBe(T('grWhenAsk'));
    await press('tb:w:friend:ny:real');
    expect(greetingSent().look).toBe('real');
  });
  it('a look the bot does not know is never sent (the default look instead)', async () => {
    h.api.greetingLookOnFlag = true;
    await say('/maktub');
    await press('tb:k');
    await press('tb:n:friend');
    await press('tb:t:friend');
    await press('tb:x:friend:0');
    await press('tb:l:friend:boss');
    expect(h.api.lettersCalls.some((c) => c.op === 'linkCreate')).toBe(false);   // an unknown look is refused: nothing is created
    await press('tb:w:friend:now:boss');
    expect(greetingSent().look).toBeUndefined();
  });
});
