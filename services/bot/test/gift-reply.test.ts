// Decision 53: answering a gift from the chat: the "Javob yozish" button on the gift push, a short step, 200 characters, once; the sender is told and never named.
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LANGS, t } from '@archajon/shared';
import { createNotifier, render, type NotificationsPort, type QueuedNotification } from '../src/notifier.js';
import { BASE, U, msg, setup, uid } from './helpers.js';

const h = setup();
afterAll(() => h.sql.end());
afterEach(() => {   // decision 55a: nothing sent or rewritten here is without a button
  expect(h.tg.sent.filter((s) => (s.buttons ?? []).flat().length === 0).map((s) => s.text.slice(0, 60))).toEqual([]);
  expect(h.tg.textEdits.filter((s) => s.buttons.flat().length === 0).map((s) => s.text.slice(0, 60))).toEqual([]);
});
beforeEach(() => { h.tg.sent.length = 0; h.tg.textEdits.length = 0; h.api.giftReplies.length = 0; h.api.giftError = null; h.api.fail = false; });

const ORDER = '3f2b8c1e-5a47-4d0e-9b6a-1c2d3e4f5a6b';
const press = (data: string) => h.deliver({ update_id: uid(), callback_query: { id: `cb${uid()}`, from: U, chat_instance: 'x', data, message: { message_id: 77, date: 1, chat: { id: U.id, type: 'private', first_name: 'x' }, from: { id: 1, is_bot: true, first_name: 'b' }, text: 'x' } } });
const say = (text: string) => h.deliver(msg(text));
const last = () => h.tg.sent.at(-1)!;
const btns = (b: Array<Array<{ text: string }>> | undefined) => (b ?? []).flat();
const note = (kind: string, payload: Record<string, unknown>): QueuedNotification => ({ id: 1, userId: 1, kind, payload });

describe('the gift push', () => {
  it('carries a "Javob yozish" button that points at the gift (callback data well under 64 bytes); an older push or a broken id has none', () => {
    for (const lang of LANGS) {
      const r = render(note('gift_received', { orderId: ORDER, giftId: 'candy', treeId: 'x', lang }), BASE)!;
      expect(r.buttons!.flat().map((b) => b.text)).toContain(t(lang, 'btnGiftReply'));
      const cb = r.buttons!.flat().find((b) => 'callbackData' in b) as { callbackData: string };
      expect(cb.callbackData).toBe(`gr:${ORDER}`);
      expect(Buffer.byteLength(cb.callbackData)).toBeLessThanOrEqual(64);
      expect(r.buttons!.flat().length).toBeGreaterThanOrEqual(2);   // "open the tree" stays
    }
    for (const payload of [{ giftId: 'candy' }, { orderId: 'x'.repeat(36) }, { orderId: 12 }, { orderId: `${ORDER}; drop` }]) {
      const r = render(note('gift_received', { ...payload, lang: 'en' }), BASE)!;
      expect(r.buttons!.flat().some((b) => 'callbackData' in b), JSON.stringify(payload)).toBe(false);
    }
  });
  it('never shows who sent it, even when the payload carries such fields', () => {
    const r = render(note('gift_received', { orderId: ORDER, lang: 'en', senderId: 777001, senderName: 'Secret Sender', anonymous: true }), BASE)!;
    const all = JSON.stringify(r);
    expect(all).not.toContain('777001');
    expect(all).not.toContain('Secret Sender');
  });
});

describe('the reply push (to the sender)', () => {
  it('shows the answer in the sender\'s language with one "open" button; long text is cut to 200 characters', () => {
    for (const lang of LANGS) {
      const r = render(note('gift_reply', { giftId: 'candy', body: 'Rahmat!', lang }), BASE)!;
      expect(r.text).toBe(t(lang, 'nGiftReply').replace('{text}', 'Rahmat!'));
      expect(r.buttons!.flat()).toHaveLength(1);
    }
    expect([...render(note('gift_reply', { body: 'я'.repeat(500), lang: 'en' }), BASE)!.text].filter((c) => c === 'я')).toHaveLength(200);
  });
  it('the notifier delivers it to the sender and to nobody else', async () => {
    const queue: QueuedNotification[] = [{ id: 5, userId: 900, kind: 'gift_reply', payload: { giftId: 'candy', body: 'Rahmat!', lang: 'en' } }];
    const done: string[] = [];
    const store: NotificationsPort = { claim: async () => queue.splice(0, 20), finish: async (_id, s) => { done.push(s); } };
    const n = createNotifier({ store, tg: h.tg, baseUrl: BASE });
    expect(await n.drain()).toBe(1);
    expect(h.tg.sent.map((s) => s.chatId)).toEqual([900]);
    expect(h.tg.sent[0]!.text).toContain('Rahmat!');
    expect(done).toEqual(['sent']);
  });
});

describe('writing the reply in the chat', () => {
  it('the button starts a step with a cancel button; the next text is the reply: sent once to the API as the person, thanked with a button, the step ends', async () => {
    await press(`gr:${ORDER}`);
    expect(last().text).toBe(t('en', 'giftReplyAsk'));
    expect(btns(last().buttons).map((b) => ('callbackData' in b ? b.callbackData : ''))).toEqual(['gr:x']);
    expect(h.tg.callbacks.length).toBeGreaterThanOrEqual(1);
    await say('  Rahmat, juda yoqdi!  ');
    expect(h.api.giftReplies).toEqual([{ userId: U.id, giftId: ORDER, text: 'Rahmat, juda yoqdi!' }]);
    expect(last().text).toBe(t('en', 'giftReplySent'));
    expect(btns(last().buttons).length).toBeGreaterThanOrEqual(1);
    await say('yana bir xabar');
    expect(h.api.giftReplies).toHaveLength(1);   // the step is over: a second text is not a second reply
  });
  it('200 characters go through; 201 are refused before the API is asked, and the step stays so the person can shorten it', async () => {
    await press(`gr:${ORDER}`);
    await say('ы'.repeat(201));
    expect(last().text).toBe(t('en', 'giftReplyTooLong'));
    expect(btns(last().buttons).length).toBeGreaterThanOrEqual(1);
    expect(h.api.giftReplies).toEqual([]);
    await say('😀'.repeat(200));
    expect(h.api.giftReplies).toHaveLength(1);
    expect([...h.api.giftReplies[0]!.text]).toHaveLength(200);
  });
  it('the API\'s refusals are answered in words and with a button: already replied / gone end the step, a blocked text keeps it, a hiccup keeps it', async () => {
    await press(`gr:${ORDER}`);
    h.api.giftError = { code: 'ALREADY_REPLIED' };
    await say('salom');
    expect(last().text).toBe(t('en', 'giftReplyAlready'));
    expect(btns(last().buttons).length).toBeGreaterThanOrEqual(1);
    await say('salom');   // the step ended: nothing is sent to the API any more
    expect(h.api.giftReplies).toEqual([]);

    await press(`gr:${ORDER}`);
    h.api.giftError = { code: 'NOT_FOUND', status: 404 };
    await say('salom');
    expect(last().text).toBe(t('en', 'giftReplyGone'));

    await press(`gr:${ORDER}`);
    h.api.giftError = { code: 'TEXT_BLOCKED', status: 422 };
    await say('xxx');
    expect(last().text).toBe(t('en', 'giftReplyBlocked'));
    expect(btns(last().buttons).length).toBeGreaterThanOrEqual(1);
    await say('toza matn');   // the step stayed: the second try goes through
    expect(h.api.giftReplies).toEqual([{ userId: U.id, giftId: ORDER, text: 'toza matn' }]);

    await press(`gr:${ORDER}`);
    h.api.fail = true;
    await say('yana');
    expect(last().text).toBe(t('en', 'tempError'));
    expect(btns(last().buttons).length).toBeGreaterThanOrEqual(1);
    h.api.fail = false;
    await say('yana');
    expect(h.api.giftReplies.at(-1)!.text).toBe('yana');
  });
  it('"Bekor qilish" ends the step; a text afterwards is not a reply', async () => {
    await press(`gr:${ORDER}`);
    await press('gr:x');
    expect(h.tg.textEdits.at(-1)!.text).toBe(t('en', 'ltCancelled'));
    expect(h.tg.textEdits.at(-1)!.buttons.flat().length).toBeGreaterThanOrEqual(1);
    await say('salom');
    expect(h.api.giftReplies).toEqual([]);
  });
  it('a broken button (not an order id): the old message becomes the "this button expired" line with one button (decision 55b), and starts no step', async () => {
    await press('gr:not-an-id');
    expect(h.tg.textEdits.at(-1)!.text).toBe(t('en', 'uiStaleButton'));
    expect(h.tg.textEdits.at(-1)!.buttons.flat().length).toBe(1);
    await say('salom');
    expect(h.api.giftReplies).toEqual([]);
  });
  it('a command or a text in a group never becomes the reply; a letter draft is left to the letters box', async () => {
    await press(`gr:${ORDER}`);
    await say('/help');
    await h.deliver(msg('salom', { chat: 'group' }));
    expect(h.api.giftReplies).toEqual([]);
    await say('/cancel');
    // a letter draft (target = a tree) is not taken for a gift reply
    await h.sql`update bot.user_state set step = 'letter:3f2b8c1e-5a47-4d0e-9b6a-1c2d3e4f5a6c' where user_id = ${U.id}`;
    await say('Yangi yil muborak!');
    expect(h.api.giftReplies).toEqual([]);
  });
});
