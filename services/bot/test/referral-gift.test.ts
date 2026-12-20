// decision 102 (A + B): the referral link on the first /start and the invite query; the gift link's texts, buttons and states; the sender's push.
import { afterAll, describe, expect, it } from 'vitest';
import { LANGS, links, t, type Lang } from '@archajon/shared';
import { render } from '../src/notifier.js';
import type { Button } from '../src/ports.js';
import { BASE, FakePoints, U, USERNAME, msg, setup, uid } from './helpers.js';

const pts = new FakePoints();
const h = setup({ lang: 'uz', points: pts });
afterAll(async () => { await h.sql.end(); });
const person = () => ({ ...U, id: uid() });
const press = (from: typeof U, data: string) => ({ update_id: uid(), callback_query: { id: `cb${uid()}`, from, chat_instance: 'x', data, message: { ...msg('/start', { from }).message, message_id: 55 } } });
const lastEdit = () => h.tg.textEdits.at(-1)!;
const flat = (b: Button[][]) => b.flat();
const reset = () => { pts.calls = []; pts.fail = false; pts.refuse = null; pts.giftAnswer = null; h.tg.sent = []; h.tg.textEdits = []; h.tg.pickers = []; h.tg.editable = true; h.api.sources = []; };
const CODE = 'AbCdEf123456';
const claimButtons = (b: Button[][]) => flat(b).filter((x) => 'callbackData' in x && x.callbackData.startsWith('pts:claim:'));

describe('referral: /start ref_<id> (decision 102 A)', () => {
  it('the first /start with ref_<id> keeps the inviter with the source', async () => {
    reset();
    const me = person();
    await h.deliver(msg('/start ref_4242', { from: me }));
    await new Promise((r) => setTimeout(r, 0));
    expect(h.api.sources).toContainEqual({ userId: me.id, src: 'ref', referrerId: 4242 });
  });

  it('a malformed ref_ keeps the source only (no inviter)', async () => {
    reset();
    const me = person();
    await h.deliver(msg('/start ref_abc', { from: me }));
    await new Promise((r) => setTimeout(r, 0));
    expect(h.api.sources.filter((s) => s.userId === me.id).every((s) => s.referrerId === undefined)).toBe(true);
  });

  it('the invite query answers with the person\'s own ref link (never the tree link)', async () => {
    reset();
    const me = person();
    h.api.trees.set(me.id, { treeId: '00000000-0000-4000-8000-000000000001', title: null, guessCount: 0 });
    await h.deliver({ update_id: uid(), inline_query: { id: `iq${uid()}`, from: me, query: 'invite', offset: '' } });
    const a = h.tg.inline.at(-1)!;
    expect(a.results).toHaveLength(1);
    expect(a.results[0]!.id).toBe('invite');
    expect(a.results[0]!.text).toContain(`https://t.me/${USERNAME}?start=ref_${me.id}`);
    expect(a.results[0]!.text).not.toContain(links.tree(USERNAME, '00000000-0000-4000-8000-000000000001'));
    expect(a.results[0]!.description).toBe(t('uz', 'inlineInviteHow'));
  });

  it('the tree query (empty) keeps the tree link for a person with a tree: tree referral still works', async () => {
    reset();
    const me = person();
    const treeId = '00000000-0000-4000-8000-000000000002';
    h.api.trees.set(me.id, { treeId, title: null, guessCount: 0 });
    await h.deliver({ update_id: uid(), inline_query: { id: `iq${uid()}`, from: me, query: '', offset: '' } });
    expect(h.tg.inline.at(-1)!.results[0]!.text).toContain(links.tree(USERNAME, treeId));
  });
});

describe('gift links: the sender (decision 102 B)', () => {
  it('"Havolani nusxalash" is a copy button with the link; the share text is the gift line', async () => {
    reset();
    const p = person();
    await h.deliver(press(p, 'pts:amt:5'));
    const yes = flat(lastEdit().buttons!).find((b) => 'callbackData' in b && b.callbackData.startsWith('pts:gok:'));
    await h.deliver(press(p, (yes as { callbackData: string }).callbackData));
    const buttons = flat(lastEdit().buttons!);
    const copy = buttons.find((b) => 'copyText' in b);
    expect(copy).toEqual({ text: t('uz', 'btnPtsGiftCopy'), copyText: expect.stringMatching(new RegExp(`^https://t\\.me/${USERNAME}\\?start=g_[A-Za-z0-9_-]{12}$`)) });
    const share = buttons.find((b) => 'url' in b && b.url.startsWith('https://t.me/share/url'));
    expect(share).toBeDefined();
    expect((share as { url: string }).url).toContain('&text=');
    expect(decodeURIComponent((share as { url: string }).url)).toContain(t('uz', 'ptsGiftShareText').replace('{n}', '5 ball'));
  });

  it('the confirm screen says where the points go and for how long, and mentions the refund', async () => {
    reset();
    const p = person();
    await h.deliver(press(p, 'pts:amt:5'));
    expect(lastEdit().text).toBe(t('uz', 'ptsSendConfirmGift').replace('{n}', '5 ball'));
    expect(lastEdit().text).toContain('7 kun');
  });
});

describe('gift links: the friend (decision 102 B)', () => {
  type Answer = NonNullable<FakePoints['giftAnswer']>;
  const open = async (from: typeof U, answer: Answer | null = null, code = CODE) => { reset(); pts.giftAnswer = answer; await h.deliver(msg(`/start g_${code}`, { from })); return h.tg.sent.at(-1)!; };

  it('an open link: what it is worth once ("5 ball", not "5 ball ball") and the claim button', async () => {
    const f = person();
    const r = await open(f);
    expect(r.text).toBe(t('uz', 'ptsGiftOpen').replace('{n}', '5 ball'));
    expect(r.text).not.toContain('ball ball');
    expect(claimButtons(r.buttons!)).toHaveLength(1);
  });

  it('the sender opening their own link is told so, with no claim button', async () => {
    const me = person();
    const r = await open(me, { amount: 5, status: 'open', expiresAt: '2027-01-08T00:00:00.000Z', fromUserId: me.id, toUserId: null });
    expect(r.text).toBe(t('uz', 'ptsGiftOwn'));
    expect(claimButtons(r.buttons!)).toHaveLength(0);
  });

  it('a link that someone else already took says so (not the generic words), with no claim button', async () => {
    const f = person();
    const r = await open(f, { amount: 5, status: 'claimed', expiresAt: '2027-01-08T00:00:00.000Z', fromUserId: 1, toUserId: 999 });
    expect(r.text).toBe(t('uz', 'ptsGiftTaken'));
    expect(claimButtons(r.buttons!)).toHaveLength(0);
  });

  it('re-opening a link the person already took says so, and offers the next step (no tree -> make one)', async () => {
    const f = person();
    const r = await open(f, { amount: 5, status: 'claimed', expiresAt: '2027-01-08T00:00:00.000Z', fromUserId: 1, toUserId: f.id });
    expect(r.text).toBe(t('uz', 'ptsGiftMine'));
    expect(flat(r.buttons!).some((b) => 'webApp' in b && b.text === t('uz', 'btnCreate'))).toBe(true);
  });

  it('the same, with a tree -> "Archamga o\'tish"', async () => {
    const f = person();
    h.api.trees.set(f.id, { treeId: '00000000-0000-4000-8000-000000000003', title: null, guessCount: 0 });
    const r = await open(f, { amount: 5, status: 'claimed', expiresAt: '2027-01-08T00:00:00.000Z', fromUserId: 1, toUserId: f.id });
    expect(flat(r.buttons!).some((b) => 'webApp' in b && b.text === t('uz', 'btnGiftGoTree'))).toBe(true);
  });

  it('an expired link says it expired (the points went back to the sender)', async () => {
    const f = person();
    const r = await open(f, { amount: 5, status: 'expired', expiresAt: '2020-01-08T00:00:00.000Z', fromUserId: 1, toUserId: null });
    expect(r.text).toBe(t('uz', 'ptsGiftExpired'));
    expect(claimButtons(r.buttons!)).toHaveLength(0);
  });

  it('a claim: "+5 ball" once, and the next step; a second tap on a link taken by someone else is "taken", never a second payment', async () => {
    reset();
    const f = person();
    await h.deliver(press(f, `pts:claim:${CODE}`));
    expect(lastEdit().text).toBe(t('uz', 'ptsGiftGot').replace('{n}', '5 ball').replace('{bal}', '12 ball'));
    expect(lastEdit().text).not.toContain('ball ball');
    expect(pts.calls.filter((c) => c.method === 'claimGift')).toHaveLength(1);
    pts.refuse = 'GIFT_CLAIMED';
    pts.giftAnswer = { amount: 5, status: 'claimed', expiresAt: '2027-01-08T00:00:00.000Z', fromUserId: 1, toUserId: 999 };
    await h.deliver(press(f, `pts:claim:${CODE}`));
    expect(lastEdit().text).toBe(t('uz', 'ptsGiftTaken'));
    expect(pts.calls.filter((c) => c.method === 'claimGift')).toHaveLength(2);   // one API call per press, the ledger keeps the money safe
  });
});

describe('gift texts (decision 102 B)', () => {
  it('no text repeats the unit word after {n} in any of the seven languages', () => {
    for (const l of LANGS as readonly Lang[]) {
      const unit = t(l, 'ptsUnit');
      for (const k of ['ptsGiftOpen', 'ptsGiftGot', 'ptsSendConfirmGift', 'ptsGiftMade', 'ptsGiftShareText', 'nGiftRefunded'] as const) {
        expect(t(l, k).includes(`{n} ${unit}`) || t(l, k).includes(`${unit} ${unit}`), `${l} ${k}`).toBe(false);
      }
    }
  });
});

describe('sender pushes (decision 102 B)', () => {
  const note = (kind: string, payload: Record<string, unknown> = {}) => ({ id: 1, userId: 1, kind, payload: { lang: 'uz', ...payload } });
  it('a claimed gift: "Sovg\'ang qabul qilindi", with a button and no name of the claimer', () => {
    const r = render(note('gift_claimed'), BASE, 'uz')!;
    expect(r.text).toBe(t('uz', 'nGiftClaimed'));
    expect(r.buttons).toBeDefined();
  });
  it('an unclaimed gift that came back: "Sovg\'a olinmadi, 5 ball qaytdi."', () => {
    const r = render(note('gift_refunded', { amount: 5 }), BASE, 'uz')!;
    expect(r.text).toBe(t('uz', 'nGiftRefunded').replace('{n}', '5 ball'));
  });
  it('a refund push with a broken amount never shows a negative or NaN number', () => {
    const r = render(note('gift_refunded', { amount: 'x' }), BASE, 'uz')!;
    expect(r.text).toContain('0 ball');
  });
});
