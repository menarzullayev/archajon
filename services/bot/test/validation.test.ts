import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { t } from '../src/i18n.js';
import { HMAC_KEY, PATH_SECRET, U, WEBHOOK_SECRET, msg, newTreeId, setup, uid } from './helpers.js';
import postgres from 'postgres';

const h = setup();
afterAll(() => h.sql.end());
beforeEach(() => { h.tg.sent.length = 0; });
const last = () => h.tg.sent.at(-1)!;

describe('input validation', () => {
  it.each(['tree_' + '-'.repeat(36), 'tree_' + 'A'.repeat(36), 'tree_00000000-0000-0000-0000-00000000000', 'sir_', 'sir_abc', 'sir_' + '9'.repeat(30), 'sir_--5'])(
    '/start payload %s is a plain start: no tree param, API not asked', async (p) => {
      await h.deliver(msg(`/start ${p}`));
      expect(last().text).toContain(t('en', 'startPitch'));
      expect(JSON.stringify(last().buttons)).not.toMatch(/startapp=(tree|g)_/);   // ARCHA.57: the menu has startapp=letters / wallet, never a tree or group
    });
  it('a valid uppercase tree id is accepted, a valid group id opens the group', async () => {
    const id = newTreeId().toUpperCase();
    h.api.byId.set(id, { treeId: id, title: null, guessCount: 0, ownerId: 1 });
    await h.deliver(msg(`/start tree_${id}`));
    expect(JSON.stringify(last().buttons)).toContain(`startapp=tree_${id}`);
    await h.deliver(msg('/start sir_-1001234567890'));
    expect(JSON.stringify(last().buttons)).toContain('startapp=g_-1001234567890');
  });
  it('deep-link text in a group never exposes the Mini App button (sir_ payload in a group is a plain url button)', async () => {
    await h.deliver(msg('/start sir_-1001', { chat: 'group' }));
    expect(JSON.stringify(last().buttons)).not.toContain('webApp');
  });

  describe('POST /internal/notify body', () => {
    const ok = { userId: 9, text: 'hi' };
    it.each([
      ['text over 4096 chars', { ...ok, text: 'x'.repeat(4097) }],
      ['empty text', { ...ok, text: '' }],
      ['userId zero', { ...ok, userId: 0 }],
      ['userId negative', { ...ok, userId: -5 }],
      ['userId fractional', { ...ok, userId: 1.5 }],
      ['userId a string', { ...ok, userId: '9' }],
      ['non-https button', { ...ok, buttons: [{ text: 'a', url: 'http://example.test/' }] }],
      ['javascript: button', { ...ok, buttons: [{ text: 'a', url: 'javascript:alert(1)' }] }],
      ['9 buttons', { ...ok, buttons: Array.from({ length: 9 }, () => ({ text: 'a', url: 'https://example.test/' })) }],
      ['button text over 64', { ...ok, buttons: [{ text: 'a'.repeat(65), url: 'https://example.test/' }] }],
      ['not an object', [1, 2, 3]],
    ])('%s -> 400 and nothing sent', async (_n, body) => {
      const before = h.tg.sent.length;
      expect((await h.notify(body)).status).toBe(400);
      expect(h.tg.sent.length).toBe(before);
    });
    it('invalid JSON with a valid signature -> 400', async () => {
      expect((await h.notify('{not json')).status).toBe(400);
    });
    it('a body with 8 https buttons is accepted', async () => {
      const buttons = Array.from({ length: 8 }, (_, i) => ({ text: `b${i}`, url: `https://example.test/${i}` }));
      expect((await h.notify({ ...ok, buttons })).status).toBe(200);
      expect(last().buttons).toHaveLength(8);
    });
  });

  describe('webhook body', () => {
    it('a body over 1 MB is acknowledged but not processed', async () => {
      const r = await h.deliver({ ...msg('/help'), pad: 'x'.repeat(1_100_000) });
      expect(r.status).toBe(200);
      expect(h.tg.sent).toHaveLength(0);
    });
    it.each([['no update_id', { message: msg('/help').message }], ['negative update_id', { update_id: -1, message: msg('/help').message }], ['update_id a string', { update_id: '1', message: msg('/help').message }], ['an array', [msg('/help')]]])(
      '%s is acknowledged and ignored', async (_n, body) => {
        const r = await h.deliver(body);
        expect(r.status).toBe(200);
        expect(h.tg.sent).toHaveLength(0);
      });
    it('an unknown update type is acknowledged and does nothing', async () => {
      expect((await h.deliver({ update_id: uid(), poll_answer: { poll_id: 'p', option_ids: [0] } })).status).toBe(200);
      expect(h.tg.sent).toHaveLength(0);
    });
  });
});

describe('language choice is honoured everywhere the user sees text', () => {
  it('after /lang ru, a refused pre-checkout and the inline result speak Russian even if the Telegram client says English', async () => {
    const me = { ...U, id: uid() };
    await h.deliver({ update_id: uid(), callback_query: { id: `c${uid()}`, from: me, chat_instance: 'x', data: 'lang:ru' } });
    h.ledger.failPre = true;
    await h.deliver({ update_id: uid(), pre_checkout_query: { id: `p${uid()}`, from: me, currency: 'XTR', total_amount: 1, invoice_payload: 'x' } });
    h.ledger.failPre = false;
    expect(h.tg.preCheckout.at(-1)!.error).toBe(t('ru', 'preCheckoutError'));
    await h.deliver({ update_id: uid(), inline_query: { id: `i${uid()}`, from: me, query: '', offset: '' } });
    expect(h.tg.inline.at(-1)!.results[0]!.title).toBe(t('ru', 'inlineCreateTitle'));
  });
});

describe('GET /health', () => {
  it('database down -> 503 {ok:false, db:"down"}', async () => {
    const dead = postgres('postgres://x:y@127.0.0.1:1/z', { connect_timeout: 2, max: 1, onnotice: () => {} });
    const app = createApp({ sql: dead, bot: h.bot, tg: h.tg, hmacKey: HMAC_KEY, webhookSecret: WEBHOOK_SECRET, webhookPathSecret: PATH_SECRET });
    const r = await app.request('/health');
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ ok: false, db: 'down' });
    await dead.end({ timeout: 1 }).catch(() => {});
  });
});

