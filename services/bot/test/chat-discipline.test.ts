// Decision 55: the chat's discipline. (a) every bot message has a button (the smoke scenarios, the card / letters / gift suites and the notifier are checked in their own files; here the pushes),
// (b) a button that cannot be served becomes one short line + "Ochish" (letters, card, gifts, points, the fallback: in their own suites and the smoke scenarios), (c) every chat list pages by 10 rows.
import { afterAll, describe, expect, it } from 'vitest';
import { LANGS, t, type Lang } from '@archajon/shared';
import { createApp } from '../src/app.js';
import { createBot } from '../src/bot.js';
import { signedHeaders } from '../src/hmac.js';
import { memoryState } from '../src/state.js';
import { DEMO_NOTES } from '../src/demo.js';
import { inboxView, linkListView, sentView, targetsView } from '../src/letters.js';
import { render } from '../src/notifier.js';
import { PAGER_NOOP, PAGE_CHARS, PAGE_ROWS, pagerRow, paginate } from '../src/pager.js';
import type { Button, InboxLetter, LinkReceived, LinkSent, SentLetter } from '../src/ports.js';
import { BASE, FakeApi, FakeLedger, FakeTelegram, HMAC_KEY, PATH_SECRET, USERNAME, WEBHOOK_SECRET, connect } from './helpers.js';

const NOW = '2026-12-20T10:00:00.000Z';
const OPENS = '2026-12-31T19:00:00.000Z';
const closed = (id: number): InboxLetter => ({ id, opened: false, hintLetter: 'Z', hintWords: [], createdAt: NOW, opensAt: OPENS, self: false, blocked: false });
const opened = (id: number, body = `body ${id}`): InboxLetter => ({ id, opened: true, body, authorName: 'Zafar', hintLetter: 'Z', createdAt: NOW, self: false, blocked: false });
const sentL = (id: number): SentLetter => ({ id, treeId: 'tree-x', recipientName: 'Madina', self: false, body: `my letter ${id}`, createdAt: NOW, opensAt: OPENS, status: 'sealed', openedByOwner: false, canDelete: true });
const rcv = (id: number): LinkReceived => ({ id, opened: false, hintLetter: 'A', hintWords: [], claimedAt: NOW, opensAt: OPENS, blocked: false });
const snt = (id: number): LinkSent => ({ id, code: `Code${String(id).padStart(11, 'x')}`, status: 'waiting', anonymous: true, body: `link letter ${id}`, createdAt: NOW, expiresAt: OPENS, opensAt: null, canDelete: true });
const flat = (rows: Button[][]) => rows.flat();
const dataOf = (rows: Button[][]) => flat(rows).flatMap((b) => ('callbackData' in b ? [b.callbackData] : []));
/** the navigation row of a view: the buttons whose text is "n/m" or carries an arrow */
const navOf = (rows: Button[][], lang: Lang = 'uz') => rows.find((r) => r.some((b) => 'callbackData' in b && b.callbackData === PAGER_NOOP)) ?? [];   // lang is only for symmetry with the label checks
const labels = (row: Button[]) => row.map((b) => b.text);

describe('decision 55c: paginate', () => {
  it('10 rows a page; an empty list is one empty page; the page number is clamped', () => {
    const n = (k: number) => Array.from({ length: k }, (_, i) => i);
    expect(paginate([], 0)).toEqual({ items: [], page: 0, pages: 1 });
    expect(paginate(n(10), 0)).toMatchObject({ pages: 1 });
    expect(paginate(n(11), 0)).toMatchObject({ pages: 2 });
    expect(paginate(n(25), 0).items).toHaveLength(PAGE_ROWS);
    expect(paginate(n(25), 2)).toMatchObject({ page: 2, pages: 3, items: [20, 21, 22, 23, 24] });
    expect(paginate(n(25), 99).page).toBe(2);
    expect(paginate(n(25), -5).page).toBe(0);
    expect(paginate(n(25), Number.NaN).page).toBe(0);
  });
  it('a page also stops at the character budget, and every item lands on exactly one page', () => {
    const items = Array.from({ length: 20 }, (_, i) => i);
    const w = () => 700;
    const pages = paginate(items, 0, w).pages;
    expect(pages).toBe(Math.ceil(20 / Math.floor(PAGE_CHARS / 700)));
    const seen = Array.from({ length: pages }, (_, p) => paginate(items, p, w).items).flat();
    expect(seen).toEqual(items);
    for (let p = 0; p < pages; p++) expect(paginate(items, p, w).items.length * 700).toBeLessThanOrEqual(PAGE_CHARS);
  });
});

describe('decision 55c: the navigation row "◀ Oldingi · 2/5 · Keyingi ▶"', () => {
  it('first page: the number and "next"; middle: all three; last: "previous" and the number; one page: no row', () => {
    const go = (p: number) => `x:${p}`;
    expect(labels(pagerRow('uz', 0, 5, go))).toEqual(['1/5', `${t('uz', 'btnPgNext')} ▶`]);
    expect(labels(pagerRow('uz', 1, 5, go))).toEqual([`◀ ${t('uz', 'btnPgPrev')}`, '2/5', `${t('uz', 'btnPgNext')} ▶`]);
    expect(labels(pagerRow('uz', 4, 5, go))).toEqual([`◀ ${t('uz', 'btnPgPrev')}`, '5/5']);
    expect(pagerRow('uz', 0, 1, go)).toEqual([]);
    expect(labels(pagerRow('uz', 1, 5, go))).toEqual(['◀ Oldingi', '2/5', 'Keyingi ▶']);
  });
  it('the arrows go to the neighbours; the middle button is not an action', () => {
    const row = pagerRow('uz', 1, 5, (p) => `lt:in:${p}`);
    expect(dataOf([row])).toEqual(['lt:in:0', PAGER_NOOP, 'lt:in:2']);
  });
  it('the words exist in all 7 languages', () => {
    for (const l of LANGS) { expect(t(l, 'btnPgPrev').length, l).toBeGreaterThan(0); expect(t(l, 'btnPgNext').length, l).toBeGreaterThan(0); expect(t(l, 'uiStaleButton').length, l).toBeGreaterThan(0); }
    expect(t('uz', 'uiStaleButton')).toBe('Bu tugma eskirdi.');
  });
});

describe('decision 55c: every chat list pages by 10 rows', () => {
  const inbox = Array.from({ length: 25 }, (_, i) => closed(i + 1));
  const sent = Array.from({ length: 25 }, (_, i) => sentL(100 - i));
  const linkReceived = Array.from({ length: 12 }, (_, i) => rcv(i + 1));
  const linkSent = Array.from({ length: 13 }, (_, i) => snt(i + 1));
  const targets = Array.from({ length: 25 }, (_, i) => ({ treeId: `tree-${i}`, name: `Friend ${i}` }));
  const prev = `◀ ${t('uz', 'btnPgPrev')}`, next = `${t('uz', 'btnPgNext')} ▶`;
  type V = { text: string; buttons: Button[][] };
  const lists: [string, (page: number) => V, string, (v: V) => number][] = [
    ['inbox', (p: number) => inboxView('uz', inbox, 'Asia/Tashkent', p), 'lt:in', (v: V) => v.text.split('\n').filter((x) => x.startsWith('🔒 №')).length],
    ['sent', (p: number) => sentView('uz', sent, 'Asia/Tashkent', p), 'lt:s', (v: V) => v.text.split('\n').filter((x) => x.startsWith('№')).length],
    ['link letters (received + sent)', (p: number) => linkListView('uz', { received: linkReceived, sent: linkSent }, 'Asia/Tashkent', p, 'https://t.me/b'), 'lk:l', (v: V) => v.text.split('\n').filter((x) => /^(🔒 |)№\d+ /.test(x)).length],
    ['who to write to', (p: number) => targetsView('uz', targets, p), 'lt:wp', (v: V) => dataOf(v.buttons).filter((d) => d.startsWith('lt:w:tree-')).length],
  ];
  it.each(lists)('%s: first page has "next" only, the middle one both, the last one "previous" only; at most 10 rows a page; callback data fits 64 bytes', (_name, view, prefix, count) => {
    const pages = [0, 1, 2].map((p) => view(p));
    expect(labels(navOf(pages[0]!.buttons))).toEqual(['1/3', next]);
    expect(labels(navOf(pages[1]!.buttons))).toEqual([prev, '2/3', next]);
    expect(labels(navOf(pages[2]!.buttons))).toEqual([prev, '3/3']);
    expect(dataOf([navOf(pages[1]!.buttons)])).toEqual([`${prefix}:0`, PAGER_NOOP, `${prefix}:2`]);
    for (const v of pages) {
      expect(count(v)).toBeLessThanOrEqual(PAGE_ROWS);
      for (const d of dataOf(v.buttons)) expect(Buffer.byteLength(d), d).toBeLessThanOrEqual(64);
    }
    expect(pages.map(count).reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(25);   // nothing is lost between the pages
    expect(view(99).buttons).toEqual(pages[2]!.buttons);   // a stale "next" past the end shows the last page
  });
  it('a list that fits one page has no navigation row; an empty list says so in words and has a way back', () => {
    for (const v of [inboxView('uz', inbox.slice(0, 10), null, 0), sentView('uz', sent.slice(0, 10), null, 0), targetsView('uz', targets.slice(0, 10), 0)]) expect(navOf(v.buttons)).toEqual([]);
    const empty = [[inboxView('uz', [], null, 0), 'ltInboxEmpty'], [sentView('uz', [], null, 0), 'ltSentEmpty'], [linkListView('uz', { received: [], sent: [] }, null, 0, 'https://t.me/b'), 'lkListEmpty'], [targetsView('uz', [], 0), 'ltWhoEmpty']] as const;
    for (const [v, key] of empty) {
      expect(v.text, key).toContain(t('uz', key));
      expect(navOf(v.buttons), key).toEqual([]);
      expect(flat(v.buttons).length, key).toBeGreaterThanOrEqual(1);
    }
  });
  it('ten letters of 500 characters still fit one Telegram message on every page, in every language', () => {
    const long = Array.from({ length: 30 }, (_, i) => opened(i + 1, 'я'.repeat(500)));
    for (const l of LANGS) for (let p = 0; p < 10; p++) expect(inboxView(l, long, null, p).text.length, `${l} page ${p}`).toBeLessThanOrEqual(4096);
    const pages = paginate(long.map((x) => ({ x })), 0, () => 120 + 500).pages;
    expect(pages).toBeGreaterThan(3);   // 30 long letters need more than 3 pages: the budget, not only the 10 rows, cuts a page
  });
  it('the labels follow the language (all 7)', () => {
    for (const l of LANGS) {
      const row = navOf(inboxView(l, inbox, null, 1).buttons, l);
      expect(labels(row), l).toEqual([`◀ ${t(l, 'btnPgPrev')}`, '2/3', `${t(l, 'btnPgNext')} ▶`]);
    }
  });
});

describe('decision 55a: the messages the app sends on its own', () => {
  const sql = connect();
  afterAll(() => sql.end());
  it('/internal/notify with no buttons of its own carries the Mini App button, in the person\'s language; one with buttons keeps them', async () => {
    const tg = new FakeTelegram(); const state = memoryState();
    await state.setLang(77, 'ru');
    const app = createApp({ sql, bot: createBot({ token: '123:t', username: USERNAME, baseUrl: BASE, ledger: new FakeLedger(), api: new FakeApi(), tg, state }), tg, state, hmacKey: HMAC_KEY, webhookSecret: WEBHOOK_SECRET, webhookPathSecret: PATH_SECRET,
      openButton: (l) => ({ text: t(l, 'btnOpen'), webApp: `${BASE}/app/` }) });
    const post = (body: unknown) => { const raw = JSON.stringify(body); return app.request('/internal/notify', { method: 'POST', headers: signedHeaders(HMAC_KEY, raw), body: raw }); };
    expect((await post({ userId: 77, text: 'hello' })).status).toBe(200);
    expect(tg.sent.at(-1)!.buttons).toEqual([[{ text: t('ru', 'btnOpen'), webApp: `${BASE}/app/` }]]);
    expect((await post({ userId: 78, text: 'hello' })).status).toBe(200);
    expect(tg.sent.at(-1)!.buttons).toEqual([[{ text: t('uz', 'btnOpen'), webApp: `${BASE}/app/` }]]);   // nobody chose a language: Uzbek
    await post({ userId: 77, text: 'hello', buttons: [{ text: 'Go', url: 'https://example.test/x' }] });
    expect(tg.sent.at(-1)!.buttons).toEqual([[{ text: 'Go', url: 'https://example.test/x' }]]);
  });
});

describe('decision 55a: every push has a button', () => {
  it('every notification kind, as the demo samples it, in every language', () => {
    for (const lang of LANGS) {
      for (const n of DEMO_NOTES) {
        const r = render({ id: 1, userId: 1, kind: n.kind, payload: { lang, ...(n.payload ?? {}) } }, BASE, lang);
        expect(r, `${n.id} ${lang}`).not.toBeNull();
        expect((r!.buttons ?? []).flat().length, `${n.id} ${lang}: a push without a button`).toBeGreaterThanOrEqual(1);
      }
    }
  });
});
