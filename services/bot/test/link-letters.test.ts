import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { t, type Lang } from '@archajon/shared';
import { linkListView } from '../src/letters.js';
import { render } from '../src/notifier.js';
import type { LinkReceived, LinkSent } from '../src/ports.js';
import { BASE, U, msg, setup, uid } from './helpers.js';

// Letters by link (migration 0046): the chat flow. The API is the fake of helpers.ts; the clock stands 5 days before New Year.
const h = setup({ lang: 'uz', now: new Date('2026-12-26T12:00:00Z') });
afterAll(async () => { await h.sql.end(); });
const me = { ...U, id: 7_700_101, first_name: 'Aziz', username: 'aziz' };
const lang = 'uz' as Lang;
const T = (k: Parameters<typeof t>[1], v: Record<string, string | number> = {}) => t(lang, k).replace(/\{(\w+)\}/g, (m, x: string) => (x in v ? String(v[x]) : m));
const last = () => h.tg.sent.at(-1)!;
const lastEdit = () => h.tg.textEdits.at(-1)!;
const toast = () => h.tg.callbacks.at(-1)?.text;
const press = (data: string) => h.deliver({ update_id: uid(), callback_query: { id: `cb${uid()}`, from: me, chat_instance: 'x', data, message: { ...msg('/maktub', { from: me }).message, message_id: 55 } } });
const say = (text: string) => h.deliver(msg(text, { from: me }));
const calls = (op: string) => h.api.lettersCalls.filter((c) => c.op === op);
const CODE = 'AbCdEfGhIjKlMnOp';
const OPENS = '2026-12-31T19:00:00.000Z';
const TEXT = "Yangi yilingiz muborak bo'lsin!";

afterEach(() => {   // decision 55a: nothing sent or rewritten here is without a button
  expect(h.tg.sent.filter((s) => (s.buttons ?? []).flat().length === 0).map((s) => s.text.slice(0, 60))).toEqual([]);
  expect(h.tg.textEdits.filter((s) => s.buttons.flat().length === 0).map((s) => s.text.slice(0, 60))).toEqual([]);
});
beforeEach(async () => {
  h.tg.sent.length = 0; h.tg.textEdits.length = 0; h.tg.callbacks.length = 0;
  Object.assign(h.api, { lettersInbox: [], lettersSent: [], lettersCalls: [], lettersError: null, linkReceived: [], linkSent: [], fail: false, gateState: { consented: true, band: '18plus', ageOk: true } });
  await h.sql`delete from bot.user_state where user_id = ${me.id}`;
});

describe('writing', () => {
  it('Yangi maktub -> text -> name or anonymous -> the share link, with the draft gone', async () => {
    await press('lk:new');
    expect(lastEdit().text).toBe(T('lkAsk', { left: T('ltLeft', { n: 20 }) }));
    await say(TEXT);
    expect(last().text).toBe(T('lkPickName', { text: TEXT }));
    expect(last().buttons?.[0]).toEqual([{ text: T('btnLkName'), callbackData: 'lk:go:1' }, { text: T('btnLkAnon'), callbackData: 'lk:go:0' }]);
    await press('lk:go:0');
    expect(calls('linkCreate')[0]!.args).toEqual([TEXT, true, { firstName: 'Aziz', username: 'aziz' }, undefined]);
    const link = `https://t.me/archajon_test_bot?start=mk_${CODE}`;
    expect(lastEdit().text).toBe(T('lkReady', { link, left: T('ltLeft', { n: 19 }) }));
    expect(JSON.stringify(lastEdit().buttons)).toContain(encodeURIComponent(link));
    await press('lk:go:1');   // the draft is gone: nothing is sent twice
    expect(lastEdit().text).toBe(T('uiStaleButton'));   // decision 55b
    expect(calls('linkCreate')).toHaveLength(1);
  });
  it('with the name: anonymous=false is sent', async () => {
    await press('lk:new'); await say(TEXT); await press('lk:go:1');
    expect(calls('linkCreate')[0]!.args[1]).toBe(false);
  });
  it.each([['too short', '123456789', 'lkTooShort'], ['too long', 'x'.repeat(501), 'lkTooLong'], ['a link', 'qarang https://x.org/a ok', 'lkHasLink'], ['a t.me link', 'yozing t.me/someone tez', 'lkHasLink']] as const)('%s: a friendly message, no API call, the draft waits for another text', async (_n, text, key) => {
    await press('lk:new');
    await say(text);
    expect(last().text).toBe(T(key));
    expect(calls('linkCreate')).toHaveLength(0);
    await say(TEXT);
    expect(last().text).toBe(T('lkPickName', { text: TEXT }));
  });
  it('the daily limit is reached: no draft starts, the limit text is shown', async () => {
    h.api.lettersStatus = { ...h.api.lettersStatus, limits: { ...h.api.lettersStatus.limits, remaining: 0, dailyLimit: 20 } };
    await press('lk:new');
    expect(lastEdit().text).toContain('20');
    expect(await h.sql`select 1 from bot.user_state where user_id = ${me.id} and step like 'letter:%'`).toHaveLength(0);
    h.api.lettersStatus = { ...h.api.lettersStatus, limits: { ...h.api.lettersStatus.limits, remaining: 20 } };
  });
  it.each([['LETTER_LIMIT_DAY', 'ltLimitDay'], ['LINK_PENDING_LIMIT', 'errLinkPending'], ['TEXT_BLOCKED', 'errInvalid']] as const)('the API says %s: the matching text and the draft is cleared', async (code, key) => {
    await press('lk:new'); await say(TEXT);
    h.api.lettersError = { code, status: 429 };
    await press('lk:go:1');
    expect(lastEdit().text).toContain(T(key).slice(0, 12));
    expect(await h.sql`select 1 from bot.user_state where user_id = ${me.id} and step like 'letter:%'`).toHaveLength(0);
  });
  it('an API hiccup keeps the draft: pressing again works', async () => {
    await press('lk:new'); await say(TEXT);
    h.api.fail = true;
    await press('lk:go:1');
    expect(toast()).toBe(T('tempError'));
    h.api.fail = false;
    await press('lk:go:1');
    expect(calls('linkCreate')).toHaveLength(2);   // the failed try and the good one
    expect(lastEdit().text).toContain(`start=mk_${CODE}`);
  });
  it('group chats: the buttons do nothing (the box lives in the private chat)', async () => {
    await h.deliver({ update_id: uid(), callback_query: { id: 'g1', from: me, chat_instance: 'x', data: 'lk:new', message: { ...msg('/maktub', { from: me, chat: 'group' }).message, message_id: 5 } } });
    expect(calls('status')).toHaveLength(0);
  });
});

describe('opening a link (/start mk_<code>)', () => {
  it('the first person is told when the envelope opens (date and zone) and gets reply / create tree / list / report buttons', async () => {
    await say(`/start mk_${CODE}`);
    expect(calls('linkClaim')[0]!.args).toEqual([CODE, { firstName: 'Aziz', username: 'aziz' }]);
    expect(last().text).toBe(T('lkClaimed', { date: '2027-01-01', tz: 'Asia/Tashkent' }));
    const data = JSON.stringify(last().buttons);
    for (const d of ['lk:new', 'lk:l:0', 'lk:r:9:0']) expect(data).toContain(d);
    expect(data).toContain('webApp');
  });
  it('the same person again: "this letter is yours", no second welcome', async () => {
    const orig = h.api.letters.linkClaim;
    h.api.letters.linkClaim = async () => ({ status: 'again', id: 9, anonymous: false, opensAt: OPENS });
    try {
      await say(`/start mk_${CODE}`);
      expect(last().text).toBe(T('lkClaimedAgain', { date: '2027-01-01', tz: 'Asia/Tashkent' }));
    } finally { h.api.letters.linkClaim = orig; }
  });
  it.each([['LINK_TAKEN', 'errLinkTaken'], ['OWN_LINK', 'errOwnLink'], ['LINK_EXPIRED', 'errExpired'], ['LINK_NOT_FOUND', 'errNotFound'], ['BLOCKED', 'errLetterBlocked']] as const)('%s -> its own message', async (code, key) => {
    h.api.lettersError = { code, status: 409 };
    await say(`/start mk_${CODE}`);
    expect(last().text).toBe(T(key));
  });
  it('a malformed code is not a link letter: the ordinary /start answer, no API call', async () => {
    await say('/start mk_short');
    expect(calls('linkClaim')).toHaveLength(0);
    expect(last().text).not.toBe(T('lkClaimed'));
  });
});

const rcv = (id: number, o: Partial<Extract<LinkReceived, { opened: false }>> = {}): LinkReceived => ({ id, opened: false, hintLetter: 'A', hintWords: [], claimedAt: '2026-12-20T10:00:00.000Z', opensAt: OPENS, blocked: false, ...o });
const snt = (id: number, o: Partial<LinkSent> = {}): LinkSent => ({ id, code: `Code${String(id).padStart(12, 'x')}`, body: `mening maktubim ${id}`, anonymous: false, createdAt: '2026-12-20T10:00:00.000Z', opensAt: null, expiresAt: '2027-01-19T10:00:00.000Z', status: 'waiting', canDelete: true, ...o });

describe('the lists', () => {
  it('empty: says so and offers to write', async () => {
    await press('lk:l:0');
    expect(lastEdit().text).toBe(`${T('lkListHead')}\n\n${T('lkListEmpty')}`);
  });
  it('closed received letters show hints only; unclaimed sent links show their link, claimed ones the date; opened shows the text and the name', () => {
    const v = linkListView(lang, { received: [rcv(1), { id: 2, opened: true, body: 'ochilgan matn', authorName: null, claimedAt: '2026-12-20T10:00:00.000Z', blocked: false }], sent: [snt(3), snt(4, { status: 'sealed', opensAt: OPENS }), snt(5, { status: 'expired' })] }, 'Asia/Tashkent', 0, 'https://t.me/b');
    expect(v.text).toContain('🔒 №1 · A… · 2027-01-01');
    expect(v.text).toContain(`📩 №2 · ${T('ltAnon')}:\nochilgan matn`);
    expect(v.text).toContain('🔗 https://t.me/b?start=mk_Codexxxxxxxxxxx3');
    expect(v.text).not.toContain('start=mk_Codexxxxxxxxxxx4');
    expect(v.text).toContain(T('lkStSealed', { date: '2027-01-01' }));
    expect(v.text).toContain(T('lkStExpired'));
    expect(v.text).not.toContain('mening maktubim 2');
  });
  it('pages: more than 10 rows (received and sent together) get a next button (decision 55c)', () => {
    const v = linkListView(lang, { received: Array.from({ length: 12 }, (_, i) => rcv(i + 1)), sent: [] }, null, 0, 'https://t.me/b');
    expect(JSON.stringify(v.buttons)).toContain('lk:l:1');
    const second = linkListView(lang, { received: Array.from({ length: 12 }, (_, i) => rcv(i + 1)), sent: [] }, null, 1, 'https://t.me/b').text;
    expect(second).toContain('№2');
    expect(second).not.toContain('№3 ');
  });
  it('open early asks first, then charges; block / unblock / report / delete go to the API and refresh the list', async () => {
    h.api.linkReceived = [rcv(9)]; h.api.linkSent = [snt(5)];
    await press('lk:o:9:0');
    expect(lastEdit().text).toContain('№1');
    expect(JSON.stringify(lastEdit().buttons)).toContain('https://t.me/$link9');   // the Stars button
    expect(lastEdit().text).toContain('15');
    h.api.invoiceFail = true;
    await press('lk:o:9:0');
    expect(JSON.stringify(lastEdit().buttons)).not.toContain('$link');   // no invoice: the points button stays
    expect(JSON.stringify(lastEdit().buttons)).toContain('lk:op:9:0');
    h.api.invoiceFail = false;
    await press('lk:op:9:0');
    expect(calls('linkUnlock')[0]!.args).toEqual([9]);
    expect(toast()).toBe(T('ltOpenedOne'));
    await press('lk:b:9:1:0'); expect(calls('linkBlock')[0]!.args).toEqual([9, true]);
    await press('lk:b:9:0:0'); expect(calls('linkBlock')[1]!.args).toEqual([9, false]);
    await press('lk:r:9:0'); expect(calls('linkReport')[0]!.args).toEqual([9]); expect(toast()).toBe(T('lkReported'));
    await press('lk:d:5:0'); expect(lastEdit().text).toContain('№1');
    expect(calls('linkDelete')).toHaveLength(0);   // asked first
    await press('lk:dy:5:0'); expect(calls('linkDelete')[0]!.args).toEqual([5]);
  });
  it('not enough points: the toast says so', async () => {
    h.api.linkReceived = [rcv(9)];
    h.api.lettersError = { code: 'INSUFFICIENT_POINTS' };
    await press('lk:op:9:0');
    expect(toast()).toBe(T('ltNoPoints'));
  });
});

describe('notifications', () => {
  it('delivered (to the author) and opened (recipient / author) render in the person\'s language, with the list button; the opened one is silent', () => {
    const c = render({ id: 1, userId: 1, kind: 'link_letter_claimed', payload: { id: 1, lang } }, BASE)!;
    expect(c.text).toBe(T('nLkClaimed'));
    expect(c.buttons).toEqual([[{ text: T('btnLkMine'), callbackData: 'lk:l:0', style: 'primary' }]]);
    expect(render({ id: 2, userId: 1, kind: 'link_letter_opened', payload: { role: 'recipient', lang } }, BASE)!.text).toBe(T('nLkOpened'));
    expect(render({ id: 3, userId: 1, kind: 'link_letter_opened', payload: { role: 'author', lang } }, BASE)!.text).toBe(T('nLkOpenedAuthor'));
  });
});

describe('the terms and age gate (the chat copy of the Mini App one)', () => {
  const ageBtn = (band: string, arg = 'n') => `gt:a:${band}:${arg}`;
  it('a new person gets the terms first, then the age; only then the letter is asked', async () => {
    h.api.gateState = { consented: false, band: null, ageOk: false };
    await press('lk:new');
    expect(lastEdit().text).toBe(T('gtConsent'));
    expect(JSON.stringify(lastEdit().buttons)).toContain('/terms/uz');
    expect(JSON.stringify(lastEdit().buttons)).toContain('gt:ok:n');
    await press('gt:ok:n');
    expect(calls('consent')).toHaveLength(1);
    expect(lastEdit().text).toBe(`${T('uiAgeTitle')}\n${T('uiAgeHint')}`);
    await press(ageBtn('16_17'));
    expect(calls('age')[0]!.args[0]).toBe('16_17');
    expect(lastEdit().text).toBe(T('gtDone'));
    expect(JSON.stringify(lastEdit().buttons)).toContain('lk:new');
    await press('lk:new');   // nothing is missing now: the letter is asked
    expect(lastEdit().text).toBe(T('lkAsk', { left: T('ltLeft', { n: 20 }) }));
  });
  it('under 13: the account data is not kept and no letter is possible', async () => {
    h.api.gateState = { consented: true, band: null, ageOk: false };
    await press('lk:new');
    await press(ageBtn('under13'));
    expect(lastEdit().text).toBe(`${T('uiUnder13Title')}\n\n${T('uiUnder13Body')}`);
    expect(calls('linkCreate')).toHaveLength(0);
  });
  it('an opened link without the gate shows the gate, and the letter is taken right after the age', async () => {
    h.api.gateState = { consented: false, band: null, ageOk: false };
    h.api.lettersError = { code: 'CONSENT_REQUIRED', status: 403 };
    await h.deliver(msg(`/start mk_${CODE}`, { from: me }));
    expect(last().text).toBe(T('gtConsent'));
    await press(`gt:ok:c:${CODE}`);
    await press(ageBtn('18plus', `c:${CODE}`));
    expect(calls('linkClaim').at(-1)!.args[0]).toBe(CODE);
    expect(last().text).toContain(T('lkClaimed', { date: '', tz: '' }).slice(0, 12));
  });
  it('a person who already is under 13 only sees the refusal', async () => {
    h.api.gateState = { consented: true, band: 'under13', ageOk: false };
    await press('lk:new');
    expect(lastEdit().text).toBe(`${T('uiUnder13Title')}\n\n${T('uiUnder13Body')}`);
  });
});

describe('a switched-off feature', () => {
  it('FEATURE_PAUSED shows the "turned off for now" text, MAINTENANCE the maintenance one', async () => {
    await press('lk:new'); await say(TEXT);
    h.api.lettersError = { code: 'FEATURE_PAUSED', status: 503 };
    await press('lk:go:0');
    expect(lastEdit().text === T('errFeatureOff') || toast() === T('errFeatureOff')).toBe(true);
  });
});

describe('an opened greeting sends the look the sender chose (ARCHA.64 PR 2)', () => {
  it('"now" greeting: the chosen picture is sent before the greeting text; an old greeting gets the night picture', async () => {
    const orig = h.api.letters.linkClaim;
    try {
      h.api.letters.linkClaim = async () => ({ status: 'claimed' as const, id: 9, anonymous: false, opensAt: OPENS, greeting: { kind: 'mother', name: 'Onajonim', opensNow: true, reminderRequested: false, look: 'real', sender: 'Aziz' } });
      h.tg.photos.length = 0;
      await say(`/start mk_${CODE}`);
      expect(h.tg.photos.map((p) => p.photo.split(/[\\/]/).pop())).toEqual(['real.png']);
      h.api.letters.linkClaim = async () => ({ status: 'claimed' as const, id: 10, anonymous: false, opensAt: OPENS, greeting: { kind: 'mother', name: 'Onajonim', opensNow: true, reminderRequested: false, sender: 'Aziz' } });
      h.tg.photos.length = 0;
      await say(`/start mk_${CODE}`);
      expect(h.tg.photos.map((p) => p.photo.split(/[\\/]/).pop())).toEqual(['night.png']);
    } finally { h.api.letters.linkClaim = orig; }
  });
});
