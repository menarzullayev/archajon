// ARCHA.62: the points screens in the bot chat. Every screen edits the message the button was pressed on; money is asked of the (faked) API.
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { LANGS, POINT_COSTS, POINT_PACKS, PRO_POINTS, SEND_POINTS_DAILY_LIMIT, links, t, type Lang } from '@archajon/shared';
import { createBot } from '../src/bot.js';
import { pointsScreens } from '../src/points.js';
import { grammyTelegram, httpPoints } from '../src/http-ports.js';
import { PointsError, type Button } from '../src/ports.js';
import { memoryState } from '../src/state.js';
import { BASE, FakeApi, FakeLedger, FakePoints, FakeTelegram, HMAC_KEY, U, USERNAME, SUMMER, msg, setup, uid } from './helpers.js';

const pts = new FakePoints();
const h = setup({ lang: 'uz', points: pts });
afterAll(async () => { await h.sql.end(); });
const person = () => ({ ...U, id: uid() });
const press = (from: typeof U, data: string) => ({ update_id: uid(), callback_query: { id: `cb${uid()}`, from, chat_instance: 'x', data, message: { ...msg('/start', { from }).message, message_id: 55 } } });
const lastEdit = () => h.tg.textEdits.at(-1)!;
const all = (b: Button[][]) => b.flat();
const data = (b: Button[][]) => all(b).flatMap((x) => ('callbackData' in x ? [x.callbackData] : []));
const reset = () => { pts.calls = []; pts.fail = false; pts.refuse = null; h.tg.sent = []; h.tg.textEdits = []; h.tg.pickers = []; h.tg.editable = true; };
const pro = t('uz', 'ptsItemPro');

describe('entry and shape of every screen', () => {
  it('"🎯 Ballarim" on the /start menu is a chat button, not the Mini App', async () => {
    reset();
    await h.deliver(msg('/start', { from: person() }));
    const first = h.tg.sent.at(-1)!;
    expect(all(first.buttons!).find((b) => b.text === t('uz', 'btnMenuPoints'))).toEqual({ text: t('uz', 'btnMenuPoints'), callbackData: 'pts:home' });
  });

  it('home: balance, what friends brought, Pro and the five pack prices, edited into the same message (no new message)', async () => {
    reset();
    await h.deliver(press(person(), 'pts:home'));
    const e = lastEdit();
    expect(h.tg.sent).toEqual([]);
    expect([e.chatId === e.chatId, e.messageId]).toEqual([true, 55]);
    expect(e.text).toContain('Balans: 12 ball');
    expect(e.text).toContain("Taklif qilgan do'stlaring: 3 ta · Ulardan olgan balling: 3 ball");
    expect(e.text).toContain(t('uz', 'ptsProOff'));
    for (const p of POINT_PACKS) expect(e.text).toContain(`\n• ${p.points} ball — ${p.stars} ⭐`);   // decision 71: one pack per line
    expect(e.text).not.toContain('💡');   // the earning hint is only for an empty balance
    expect(all(e.buttons).find((b) => 'switchInline' in b)).not.toHaveProperty('style');
    expect(data(e.buttons)).toEqual(['pts:spend', 'pts:packs', 'pts:send', 'pts:mar', 'pts:rate:g:1', 'pts:rules', 'pts:back']);
    expect(all(e.buttons).some((b) => 'switchInline' in b)).toBe(true);
    pts.homeAnswer = { ...pts.homeAnswer, pro: { active: true, until: '2031-02-01T10:00:00.000Z' } };
    await h.deliver(press(person(), 'pts:home'));
    expect(lastEdit().text).toContain('2031-02-01');
    pts.homeAnswer = { ...pts.homeAnswer, pro: { active: false, until: null } };
  });

  it('decision 71: at 0 points home and the spend list say how to earn points, and the invite button is green', async () => {
    reset();
    const saved = pts.homeAnswer;
    pts.homeAnswer = { ...saved, balance: 0 };
    try {
      await h.deliver(press(person(), 'pts:home'));
      const e = lastEdit();
      expect(e.text).toContain(t('uz', 'ptsEarnHint').replace('{ref}', '1'));
      expect(e.buttons[0]).toEqual([expect.objectContaining({ switchInline: '', style: 'success' })]);   // decision 72: first row
      await h.deliver(press(person(), 'pts:spend'));
      expect(lastEdit().text).toContain(t('uz', 'ptsEarnHint').replace('{ref}', '1'));
    } finally {
      pts.homeAnswer = saved;
    }
  });

  it('decision 75: the spend list has the exact uz text, the chat items first, then the app items with 🔶, no retry; invite is first and green only at 0 points', async () => {
    reset();
    const saved = pts.homeAnswer;
    const label = (k: 'ptsItemPro' | 'ptsItemAllTree' | 'ptsItemAllCard' | 'ptsItemDesign' | 'ptsItem3d' | 'ptsItemVideo' | 'ptsItemAiImage' | 'ptsItemAiVideo' | 'ptsItemLetter', cost: number) => `${t('uz', k)} — ${cost} ${t('uz', 'ptsUnit')}`;
    const order = [
      label('ptsItemPro', PRO_POINTS.points), label('ptsItemAllTree', POINT_COSTS.all_tree_designs), label('ptsItemAllCard', POINT_COSTS.all_card_designs),
      `🔶 ${label('ptsItemDesign', POINT_COSTS.design)}`, `🔶 ${label('ptsItem3d', POINT_COSTS.premium_3d_design)}`,
      `🔶 ${label('ptsItemVideo', POINT_COSTS.video_greeting)}`, `🔶 ${label('ptsItemAiImage', POINT_COSTS.ai_image)}`, `🔶 ${label('ptsItemAiVideo', POINT_COSTS.ai_video)}`,
      `🔶 ${label('ptsItemLetter', POINT_COSTS.letter_unlock)}`,
    ];
    try {
      expect(t('uz', 'ptsSpendTitle')).toBe("🛍 Ballar bilan nima olish mumkin\nBalans: {bal}");
      expect(t('uz', 'ptsSpendHint')).toBe("Pro va barcha dizaynlar shu yerning o'zida olinadi; 🔶 belgili tugmalar ilovada ochiladi — u yerda dizayn yoki tilakni tanlaysan.");

      pts.homeAnswer = { ...saved, balance: 12 };
      await h.deliver(press(person(), 'pts:spend'));
      let e = lastEdit();
      expect(e.text).toBe(`🛍 Ballar bilan nima olish mumkin\nBalans: 12 ball\n\n${t('uz', 'ptsSpendHint')}`);
      expect(all(e.buttons).map((b) => b.text)).toEqual([...order, t('uz', 'btnInvite'), t('uz', 'btnBack')]);
      expect(all(e.buttons).map((b) => b.text).some((s) => s.includes('Qayta urinish'))).toBe(false);
      expect(all(e.buttons).find((b) => 'switchInline' in b)).not.toHaveProperty('style');
      expect(e.buttons.at(-1)).toEqual([{ text: t('uz', 'btnBack'), callbackData: 'pts:home' }]);

      pts.homeAnswer = { ...saved, balance: 0 };
      await h.deliver(press(person(), 'pts:spend'));
      e = lastEdit();
      expect(e.buttons[0]).toEqual([expect.objectContaining({ switchInline: '', style: 'success' })]);
      expect(all(e.buttons).filter((b) => 'switchInline' in b)).toHaveLength(1);
      expect(all(e.buttons).map((b) => b.text)).toEqual([t('uz', 'btnInvite'), ...order, t('uz', 'btnBack')]);
    } finally {
      pts.homeAnswer = saved;
    }
  });

  it('decision 77: the rules screen is grouped, has the exact uz text with the current prizes, every language has the four prizes and no leftover placeholder, and fits a caption', async () => {
    reset();
    await h.deliver(press(person(), 'pts:rules'));
    // the uz template from shared i18n with the current constants filled in
    const uz = t('uz', 'ptsRules').replace('{ref}', '1 ball').replace('{p1}', '50 ball').replace('{p2}', '30 ball').replace('{p3}', '15 ball').replace('{p4}', '5 ball')
      .replace('{pro}', '60 ball').replace('{days}', '30').replace('{limit}', '50 ball');
    expect(lastEdit().text).toBe(uz);
    expect(uz.split('\n')).toEqual(['📖 Ball qoidalari', '', expect.stringContaining('Ball olish'), expect.any(String), expect.any(String), expect.any(String), '', expect.stringContaining('Ball sarflash'), expect.any(String), expect.any(String)]);
    expect(lastEdit().text).toContain("• Do'sting havolang orqali kelib, archasini yaratsa yoki archangga taxmin qilsa — +1 ball (har bir do'st uchun bir marta).");
    expect(lastEdit().text).toContain("1-o'rin 50 ball, 2–3-o'rin 30 ball, 4–10-o'rin 15 ball, 11–100-o'rin 5 ball.");
    expect(lastEdit().text).toContain("• Pro: 60 ball evaziga 30 kun, bir martalik (o'zi uzaymaydi).");
    expect(lastEdit().text).toContain("• Do'stlaringga kuniga jami 50 ballgacha yuborishing mumkin.");
    // every language, not only the bot's (uz) chat: the screen is a plain function of the language
    const { rules } = pointsScreens({ points: pts, app: () => 'x' });
    for (const lang of LANGS) {
      const text = rules(lang).text;
      for (const prize of [50, 30, 15, 5]) expect(text, lang).toContain(`${prize} ${t(lang, 'ptsUnit')}`);
      expect(text, lang).not.toContain('{');
      expect(text.length, lang).toBeLessThan(1024);
    }
  });

  it('every inner screen has "← Orqaga" (home) and the invite button; the screens are short enough for a caption (1024)', async () => {
    reset();
    for (const d of ['pts:spend', 'pts:packs', 'pts:send', 'pts:mar', 'pts:rate:g:1', 'pts:rate:i:1', 'pts:rules']) {
      await h.deliver(press(person(), d));
      const e = lastEdit();
      expect(data(e.buttons), d).toContain('pts:home');
      expect(all(e.buttons).some((b) => 'switchInline' in b), d).toBe(true);
      expect(e.text.length, d).toBeLessThan(1024);
    }
    expect(h.tg.sent).toEqual([]);
  });

  it('every screen is complete in all 7 languages: no placeholder left over', async () => {
    for (const l of LANGS) {
      const p = person();
      await h.state!.setLang(p.id, l as Lang);
      for (const d of ['pts:home', 'pts:spend', 'pts:ask:pro', 'pts:packs', 'pts:pack:pack_25', 'pts:send', 'pts:amt:5', 'pts:mar', 'pts:rate:g:1', 'pts:rate:i:1', 'pts:rules']) {
        reset(); pts.homeAnswer = { ...pts.homeAnswer, balance: 100 };
        await h.deliver(press(p, d));
        const e = lastEdit();
        expect(e.text, `${l} ${d}`).not.toMatch(/\{\w+\}/);
        for (const b of all(e.buttons)) expect(b.text, `${l} ${d}`).not.toMatch(/\{\w+\}/);
      }
    }
    pts.homeAnswer = { ...pts.homeAnswer, balance: 12 };
  });

  it('an API that is down turns the SAME message into a short retry screen (not a new message, no raw error); retry repeats the same press', async () => {
    reset(); pts.fail = true;
    await h.deliver(press(person(), 'pts:mar'));
    const e = lastEdit();
    expect(e.text).toBe(t('uz', 'ptsError'));
    expect(h.tg.sent).toEqual([]);
    expect(all(e.buttons).find((b) => b.text === t('uz', 'btnPtsRetry'))).toEqual({ text: t('uz', 'btnPtsRetry'), callbackData: 'pts:mar' });
    expect(data(e.buttons)).toContain('pts:home');
    pts.fail = false;
  });

  it('a message too old to edit is answered with a new message instead of silence; every press is answered', async () => {
    reset(); h.tg.editable = false; h.tg.callbacks = [];
    await h.deliver(press(person(), 'pts:rules'));
    expect(h.tg.sent.at(-1)!.text).toContain(t('uz', 'ptsRules').slice(0, 12));
    expect(h.tg.callbacks).toHaveLength(1);
  });

  it('"pts:noop" and a made-up callback do nothing harmful and are answered', async () => {
    reset(); h.tg.callbacks = [];
    await h.deliver(press(person(), 'pts:noop'));
    await h.deliver(press(person(), 'pts:zzz'));
    expect(h.tg.callbacks).toHaveLength(2);
    expect(pts.calls.filter((c) => c.method !== 'home')).toEqual([]);
  });
});

describe('/ballar', () => {
  it('opens the home screen as a new message in a private chat; nothing in a group; a down API gives the retry screen', async () => {
    reset();
    const p = person();
    await h.deliver(msg('/ballar', { from: p }));
    expect(h.tg.sent.at(-1)!.text).toContain('Balans: 12 ball');
    expect(data(h.tg.sent.at(-1)!.buttons!)).toContain('pts:spend');
    reset();
    await h.deliver(msg('/ballar', { from: p, chat: 'group' }));
    expect(h.tg.sent).toEqual([]);
    pts.fail = true;
    await h.deliver(msg('/ballar', { from: p }));
    expect(h.tg.sent.at(-1)!.text).toBe(t('uz', 'ptsError'));
    pts.fail = false;
  });
});

describe('spend: the ledger decides, the chat shows the result', () => {
  it('Pro: confirm screen with the price and a fresh key; "Ha" asks the ledger for pro_30d with that key and shows the end date and "open my tree"', async () => {
    reset(); pts.homeAnswer = { ...pts.homeAnswer, balance: 100 };
    const p = person();
    await h.deliver(press(p, 'pts:ask:pro'));
    const ask = lastEdit();
    expect(ask.text).toContain(`${PRO_POINTS.points} ball`);
    const yes = data(ask.buttons).find((d) => d.startsWith('pts:buy:pro:'))!;
    expect(yes).toMatch(/^pts:buy:pro:[0-9a-f]{12}$/);
    await h.deliver(press(p, yes));
    expect(pts.calls.find((c) => c.method === 'spend')!.args).toEqual([p.id, 'pro_30d', yes.split(':')[3]]);
    const done = lastEdit();
    expect(done.text).toBe(t('uz', 'ptsBoughtPro').replace('{date}', '2031-02-01').replace('{bal}', '40 ball'));
    expect(all(done.buttons)[0]).toEqual({ text: t('uz', 'btnOpenMyTree'), webApp: links.miniApp(BASE) });
    // a second press of the same button carries the same key (the ledger then answers duplicate and charges nothing)
    await h.deliver(press(p, yes));
    const keys = pts.calls.filter((c) => c.method === 'spend').map((c) => c.args[2]);
    expect(keys[0]).toBe(keys[1]);
    // a new confirm screen is a new purchase
    await h.deliver(press(p, 'pts:ask:pro'));
    expect(data(lastEdit().buttons).find((d) => d.startsWith('pts:buy:pro:'))).not.toBe(yes);
  });

  it('the two all-designs packs are sold here too, with their catalogue prices', async () => {
    reset(); pts.homeAnswer = { ...pts.homeAnswer, balance: 100 };
    await h.deliver(press(person(), 'pts:ask:tree'));
    expect(lastEdit().text).toContain(`${POINT_COSTS.all_tree_designs} ball`);
    await h.deliver(press(person(), 'pts:ask:card'));
    expect(lastEdit().text).toContain(`${POINT_COSTS.all_card_designs} ball`);
    const key = data(lastEdit().buttons).find((d) => d.startsWith('pts:buy:card:'))!;
    await h.deliver(press(person(), key));
    expect(pts.calls.filter((c) => c.method === 'spend').map((c) => c.args[1])).toEqual(['all_card_designs']);
    expect(lastEdit().text).toContain(t('uz', 'ptsItemAllCard'));
  });

  it('a failing points screen still shows the retry text and is logged with the screen name and error name, never the user id', async () => {
    reset(); pts.fail = true;
    const logged: unknown[][] = [];
    const orig = console.error;
    console.error = (...a: unknown[]) => { logged.push(a); };
    const p = person();
    try {
      await h.deliver(press(p, 'pts:rate:g:1'));
    } finally { console.error = orig; pts.fail = false; }
    expect(lastEdit().text).toBe(t('uz', 'ptsError'));
    expect(logged).toEqual([['points screen failed:', 'rate', 'Error']]);
    expect(JSON.stringify(logged)).not.toContain(String(p.id));
  });

  it('too few points: the confirm screen is replaced by "not enough" with a way to buy points; the ledger is never asked to spend', async () => {
    reset(); pts.homeAnswer = { ...pts.homeAnswer, balance: 12 };
    await h.deliver(press(person(), 'pts:ask:pro'));
    expect(lastEdit().text).toBe(t('uz', 'ptsNoPoints').replace('{need}', '60 ball').replace('{bal}', '12 ball'));
    expect(data(lastEdit().buttons)).toContain('pts:packs');
    expect(pts.calls.some((c) => c.method === 'spend')).toBe(false);
  });

  it('the ledger\'s refusals are explained on the same message: not enough, already owned, a Stars subscription is active; anything else is a retry screen', async () => {
    const key = '0123456789ab';
    for (const [code, want] of [['ALREADY_OWNED', t('uz', 'ptsOwned')], ['PRO_SUBSCRIPTION_ACTIVE', t('uz', 'ptsProActive')]] as const) {
      reset(); pts.refuse = code;
      await h.deliver(press(person(), `pts:buy:pro:${key}`));
      expect(lastEdit().text, code).toBe(want);
    }
    reset(); pts.homeAnswer = { ...pts.homeAnswer, balance: 3 }; pts.refuse = 'INSUFFICIENT_POINTS';
    await h.deliver(press(person(), `pts:buy:pro:${key}`));
    expect(lastEdit().text).toContain('3 ball');
    reset(); pts.refuse = 'SOMETHING_ELSE';
    await h.deliver(press(person(), `pts:buy:pro:${key}`));
    expect(lastEdit().text).toBe(t('uz', 'ptsError'));
    pts.homeAnswer = { ...pts.homeAnswer, balance: 12 };
  });

  it('a made-up item code or a malformed key never reaches the ledger', async () => {
    reset();
    for (const d of ['pts:ask:ai_video', 'pts:buy:ai_video:0123456789ab', 'pts:buy:pro:short', 'pts:buy:pro:ZZZZZZZZZZZZ']) await h.deliver(press(person(), d));
    expect(pts.calls.some((c) => c.method === 'spend')).toBe(false);
  });

  it('the items that need a design, a letter or a photo open the Mini App and take no points', async () => {
    reset();
    await h.deliver(press(person(), 'pts:spend'));
    const app = all(lastEdit().buttons).filter((b) => 'webApp' in b);
    expect(app).toHaveLength(6);
    for (const b of app) expect(b).toMatchObject({ webApp: links.miniApp(BASE) + '?startapp=wallet' });
    expect(app.map((b) => b.text)).toContain(`🔶 ${t('uz', 'ptsItemAiVideo')} — ${POINT_COSTS.ai_video} ball`);
    expect(pts.calls.some((c) => c.method === 'spend')).toBe(false);
  });
});

describe('buy points with Stars', () => {
  it('lists the five packs with their Stars price; a pack press asks for an invoice and shows a pay button with the link', async () => {
    reset();
    await h.deliver(press(person(), 'pts:packs'));
    // decision 73: the saving per point against the 5-point pack, the biggest one marked and green
    const packs = all(lastEdit().buttons).slice(0, 5);
    expect(packs.map((b) => b.text)).toEqual(['5 ball — ⭐19', '10 ball — ⭐35 · −8%', '25 ball — ⭐82 · −14%', '50 ball — ⭐155 · −18%', '100 ball — ⭐292 · −23% 🔥 Eng tejamkor']);
    expect(packs.map((b) => b.style)).toEqual([undefined, undefined, undefined, undefined, 'success']);
    expect(POINT_PACKS.map((p) => p.stars)).toEqual([19, 35, 82, 155, 292]);   // the texts above follow these prices
    expect(lastEdit().text).toBe(t('uz', 'ptsBuyTitle'));
    const p = person();
    await h.deliver(press(p, 'pts:pack:pack_25'));
    expect(pts.calls.find((c) => c.method === 'invoice')!.args).toEqual([p.id, 'pack_25']);
    expect(all(lastEdit().buttons)[0]).toMatchObject({ url: 'https://t.me/$inv-pack_25', style: 'primary' });
    expect(lastEdit().text).toContain('25 ball');
  });

  it('an unknown pack id shows the list again and asks nothing; a failing invoice is a retry screen', async () => {
    reset();
    await h.deliver(press(person(), 'pts:pack:pack_7'));
    await h.deliver(press(person(), 'pts:pack:pro'));
    expect(pts.calls.some((c) => c.method === 'invoice')).toBe(false);
    expect(lastEdit().text).toBe(t('uz', 'ptsBuyTitle'));
    pts.refuse = 'TOO_MANY_OPEN_INVOICES';
    await h.deliver(press(person(), 'pts:pack:pack_5'));
    expect(lastEdit().text).toBe(t('uz', 'ptsError'));
    expect(data(lastEdit().buttons)).toContain('pts:packs');
  });
});

describe('send points to a friend', () => {
  const shared = (from: typeof U, requestId: number, users: number[], messageId = 91) =>
    ({ update_id: uid(), message: { message_id: messageId, date: 1, chat: { id: from.id, type: 'private', first_name: 'A' }, from, users_shared: { request_id: requestId, users: users.map((user_id) => ({ user_id })) } } });
  const named = (from: typeof U, requestId: number, userId: number, first_name: string) =>
    ({ update_id: uid(), message: { message_id: 92, date: 1, chat: { id: from.id, type: 'private', first_name: 'A' }, from, users_shared: { request_id: requestId, users: [{ user_id: userId, first_name }] } } });
  const transfers = () => pts.calls.filter((c) => c.method === 'transfer');
  const yesOf = () => data(h.tg.sent.at(-1)!.buttons!).find((d) => d.startsWith('pts:ok:'))!;
  afterEach(() => { pts.homeAnswer = { ...pts.homeAnswer, balance: 12 }; });

  it('amount buttons show their unit; a choice edits the screen and sends the friend picker whose request id IS the amount', async () => {
    reset();
    const p = person();
    pts.homeAnswer = { ...pts.homeAnswer, balance: 100 };
    await h.deliver(press(p, 'pts:send'));
    expect(all(lastEdit().buttons).slice(0, 5).map((b) => b.text)).toEqual(['1 ball', '5 ball', '10 ball', '25 ball', '50 ball']);
    expect(lastEdit().text).toContain(`${SEND_POINTS_DAILY_LIMIT} ballgacha`);
    await h.deliver(press(p, 'pts:amt:10'));
    expect(h.tg.pickers).toEqual([{ chatId: p.id, text: t('uz', 'ptsSendKb'), buttonText: t('uz', 'btnPtsPickFriend'), requestId: 10 }]);
    expect(lastEdit().text).toContain('10 ball');
    await h.deliver(press(p, 'pts:amt:7'));   // not one of the buttons
    await h.deliver(press(p, 'pts:amt:999'));
    expect(h.tg.pickers).toHaveLength(1);
  });

  it('amounts above the balance are not offered (balance 12: 1, 5, 10 only)', async () => {
    reset();
    await h.deliver(press(person(), 'pts:send'));
    expect(data(lastEdit().buttons).filter((d) => d.startsWith('pts:amt:'))).toEqual(['pts:amt:1', 'pts:amt:5', 'pts:amt:10']);
  });

  it('zero balance: no amount buttons, the "no points" line and the earn hint; the green invite button is the first row', async () => {
    reset();
    pts.homeAnswer = { ...pts.homeAnswer, balance: 0 };
    await h.deliver(press(person(), 'pts:send'));
    const e = lastEdit();
    expect(data(e.buttons).some((d) => d.startsWith('pts:amt:'))).toBe(false);
    expect(e.text).toContain(t('uz', 'ptsSendNone'));
    expect(e.text).toContain('💡');
    expect(e.buttons[0]![0]).toMatchObject({ text: t('uz', 'btnInvite'), style: 'success' });
    expect(data(e.buttons)).toEqual(['pts:home']);
  });

  it('the picked friend gets a confirm screen, not a transfer: the name (uz dative) and the amount, "Ha, yubor" and "Bekor qilish"', async () => {
    reset();
    const p = person();
    await h.deliver(named(p, 5, 777, 'Ali'));
    expect(transfers()).toHaveLength(0);
    expect(h.tg.sent.at(-1)!.text).toBe('Aliga 5 ball yuborilsinmi?');
    expect(data(h.tg.sent.at(-1)!.buttons!)).toEqual([yesOf(), 'pts:send']);
    expect(yesOf()).toMatch(new RegExp(`^pts:ok:${p.id}:777:5:[0-9a-f]{12}$`));
  });

  it('without a name Telegram returns, the confirm uses the neutral words', async () => {
    reset();
    await h.deliver(shared(person(), 5, [777]));
    expect(h.tg.sent.at(-1)!.text).toBe(t('uz', 'ptsSendConfirmAnon').replace('{n}', '5 ball'));
    expect(transfers()).toHaveLength(0);
  });

  it('"Ha, yubor" moves the points with the key of that screen; a double tap is one transfer (same key, the ledger counts it once)', async () => {
    reset();
    const p = person();
    await h.deliver(shared(p, 5, [777]));
    const before = pts.applied.size;
    await h.deliver(press(p, yesOf()));
    await h.deliver(press(p, yesOf()));
    expect(transfers()).toHaveLength(2);
    expect(transfers().map((c) => c.args.slice(0, 3))).toEqual([[p.id, 777, 5], [p.id, 777, 5]]);
    expect(new Set(transfers().map((c) => c.args[3])).size).toBe(1);
    expect(pts.applied.size - before).toBe(1);
    expect(lastEdit().text).toBe(t('uz', 'ptsSent').replace('{n}', '5 ball').replace('{bal}', '7 ball'));
    expect(data(lastEdit().buttons)).toContain('pts:home');
  });

  it('"Bekor qilish" goes back to the send menu and moves nothing', async () => {
    reset();
    const p = person();
    await h.deliver(shared(p, 5, [777]));
    await h.deliver(press(p, 'pts:send'));
    expect(transfers()).toHaveLength(0);
    expect(lastEdit().text).toContain(t('uz', 'ptsSendTitle').split('\n')[0]!);
  });

  it('a foreign user pressing "Ha, yubor" on someone else\'s confirm screen moves nothing and edits nothing', async () => {
    reset();
    const p = person();
    await h.deliver(shared(p, 5, [777]));
    const edits = h.tg.textEdits.length;
    await h.deliver(press(person(), yesOf()));
    expect(transfers()).toHaveLength(0);
    expect(h.tg.textEdits).toHaveLength(edits);
  });

  it('every refusal has its own words: daily limit, a friend who is not in Archajon, oneself, too few points, anything else', async () => {
    const p = person();
    const sayOf = async (code: string) => { reset(); pts.refuse = code; await h.deliver(shared(p, 5, [777])); await h.deliver(press(p, yesOf())); return lastEdit().text; };
    expect(await sayOf('TRANSFER_DAILY_LIMIT')).toBe(t('uz', 'ptsSendLimit').replace('{limit}', `${SEND_POINTS_DAILY_LIMIT} ball`));
    expect(await sayOf('NOT_FOUND')).toBe(t('uz', 'ptsSendNoUser'));
    expect(await sayOf('TRANSFER_SELF')).toBe(t('uz', 'ptsSendSelf'));
    expect(await sayOf('INSUFFICIENT_POINTS')).toBe(t('uz', 'ptsNoPoints').replace('{need}', '5 ball').replace('{bal}', '12 ball'));
    expect(await sayOf('WHATEVER')).toBe(t('uz', 'ptsError'));
  });

  it('a shared-users message that is not from our picker (an amount out of range, nobody picked) moves nothing and asks nothing', async () => {
    reset();
    const p = person();
    for (const [rid, users] of [[0, [1]], [51, [1]], [7, [1]], [5, []]] as const) await h.deliver(shared(p, rid, [...users]));
    expect(transfers()).toHaveLength(0);
    expect(h.tg.sent).toHaveLength(0);
  });
});

describe('marathon and rating (today, both marathons)', () => {
  it('the marathon screen shows the caller\'s place in each, the prize tiers and a way to the ranking', async () => {
    reset();
    await h.deliver(press(person(), 'pts:mar'));
    const e = lastEdit();
    expect(e.text).toContain(t('uz', 'ptsMyPlace').replace('{rank}', '2').replace('{score}', '3'));
    expect(e.text).toContain(t('uz', 'ptsNoPlace'));
    expect(e.text).toContain('50 ball');
    expect(e.text).toContain('5 ball');
    expect(data(e.buttons)).toContain('pts:rate:g:1');
  });

  it('rating: two tabs (the open one ticked), the list with the caller marked, "my place", and a link to the full ranking in the Mini App', async () => {
    reset();
    await h.deliver(press(person(), 'pts:rate:g:1'));
    const e = lastEdit();
    expect(e.text).toContain('1. Ali — 7\n2. Vali — 3 👈');
    expect(e.text).toContain(t('uz', 'ptsRatingMine').replace('{place}', t('uz', 'ptsMyPlace').replace('{rank}', '2').replace('{score}', '3')));
    expect(all(e.buttons).slice(0, 2).map((b) => b.text)).toEqual([`✓ ${t('uz', 'btnPtsTabGuess')}`, t('uz', 'btnPtsTabInvite')]);
    expect(data(e.buttons).slice(0, 2)).toEqual(['pts:rate:g:1', 'pts:rate:i:1']);
    expect(all(e.buttons).find((b) => b.text === t('uz', 'btnPtsFullRating'))).toEqual({ text: t('uz', 'btnPtsFullRating'), webApp: links.miniApp(BASE) + '?startapp=top' });
    await h.deliver(press(person(), 'pts:rate:i:1'));
    expect(lastEdit().text).toContain(t('uz', 'ptsRatingEmpty'));          // an empty marathon is a message, not an error
    expect(lastEdit().text).toContain(t('uz', 'ptsNoPlace'));
  });

  it('paging: (decision 55c) "◀ Oldingi · n/m · Keyingi ▶" only where the arrows lead somewhere; the middle one only answers; a bad page falls back to 1', async () => {
    reset();
    pts.ratings.guesses = { ...pts.ratings.guesses, pages: 3, total: 25 };
    const prev = `◀ ${t('uz', 'btnPgPrev')}`, next = `${t('uz', 'btnPgNext')} ▶`;
    const nav = (n: number) => all(lastEdit().buttons).filter((b) => [prev, `${n}/3`, next].includes(b.text));
    await h.deliver(press(person(), 'pts:rate:g:1'));
    expect(nav(1).map((b) => b.text)).toEqual(['1/3', next]);
    expect(data([nav(1)])).toEqual(['pg:noop', 'pts:rate:g:2']);
    await h.deliver(press(person(), 'pts:rate:g:2'));
    expect(nav(2).map((b) => b.text)).toEqual([prev, '2/3', next]);
    expect(data([nav(2)])).toEqual(['pts:rate:g:1', 'pg:noop', 'pts:rate:g:3']);
    expect(pts.calls.filter((c) => c.method === 'rating').at(-1)!.args.slice(1)).toEqual(['guesses', 2]);
    await h.deliver(press(person(), 'pts:rate:g:3'));
    expect(nav(3).map((b) => b.text)).toEqual([prev, '3/3']);
    for (const bad of ['pts:rate:g:0', 'pts:rate:g:11', 'pts:rate:g:x']) { await h.deliver(press(person(), bad)); expect(pts.calls.filter((c) => c.method === 'rating').at(-1)!.args[2], bad).toBe(1); }
    pts.ratings.guesses = { ...pts.ratings.guesses, pages: 1, total: 2 };
  });
});

describe('the rules screen and the fallback', () => {
  it('the rules carry the real numbers (referral point, prizes, Pro price and days, daily limit)', async () => {
    reset();
    await h.deliver(press(person(), 'pts:rules'));
    const x = lastEdit().text;
    for (const s of ['+1 ball', '50 ball', '30 ball', '15 ball', '5 ball', `${PRO_POINTS.points} ball`, '30 kun', `${SEND_POINTS_DAILY_LIMIT} ball`]) expect(x, s).toContain(s);
  });

  it('without a points port the menu button stays the Mini App wallet and the pts: buttons are not ours', async () => {
    const tg = new FakeTelegram();
    const bot = createBot({ token: '123:t', username: USERNAME, baseUrl: BASE, ledger: new FakeLedger(), api: new FakeApi(), tg, state: memoryState(), now: () => SUMMER });
    await bot.handleUpdate(msg('/start', { from: person() }) as never);
    expect(all(tg.sent.at(-1)!.buttons!).find((b) => b.text === t('uz', 'btnMenuPoints'))).toMatchObject({ webApp: links.miniApp(BASE) + '?startapp=wallet' });
    const before = tg.callbacks.length;
    await bot.handleUpdate(press(person(), 'pts:home') as never);
    expect(tg.callbacks.length).toBe(before + 1);
    expect(tg.textEdits.map((e) => e.text)).toEqual([t('uz', 'uiStaleButton')]);   // nobody serves it: the old message becomes the "expired" line (decision 55b)
  });

  it('"pts:back" from the home screen brings the /start message back, in place', async () => {
    reset();
    await h.deliver(press(person(), 'pts:back'));
    expect(lastEdit().text).toContain(t('uz', 'startPitch'));
    expect(h.tg.sent).toEqual([]);
  });
});

describe('the HTTP ports', () => {
  const reply = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as never;
  it('httpPoints signs every call, reads answers strictly and turns a coded refusal into PointsError', async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const ok = (body: unknown) => (async (url: string, init: RequestInit) => { seen.push({ url, init }); return new Response(JSON.stringify(body)); }) as never;
    const p = httpPoints('http://api.test', HMAC_KEY, ok({ balance: 5, referral: { count: 1, points: 1 }, pro: { active: false, until: null } }));
    expect((await p.home(9)).balance).toBe(5);
    expect(seen[0]!.url).toBe('http://api.test/internal/users/9/points');
    expect(Object.keys(seen[0]!.init.headers as object).map((k) => k.toLowerCase())).toEqual(expect.arrayContaining(['x-internal-timestamp', 'x-internal-signature']));
    await httpPoints('http://api.test', HMAC_KEY, ok({ balance: 4, duplicate: false })).transfer(9, 8, 5, 'k0123456789');
    expect(JSON.parse(seen.at(-1)!.init.body as string)).toEqual({ toUserId: 8, amount: 5, key: 'k0123456789' });
    await httpPoints('http://api.test', HMAC_KEY, ok({ day: 'd', kind: 'invites', page: 1, pages: 1, total: 0, rows: [], me: null })).rating(9, 'invites', 3);
    expect(seen.at(-1)!.url).toBe('http://api.test/internal/users/9/marathon?kind=invites&page=3');
    await expect(httpPoints('http://api.test', HMAC_KEY, ok({ balance: 'x' })).home(9)).rejects.toThrow();
    await expect(httpPoints('http://api.test', HMAC_KEY, reply(409, { error: 'INSUFFICIENT_POINTS' })).spend(9, 'pro_30d', 'k0123456789')).rejects.toMatchObject({ name: 'PointsError', code: 'INSUFFICIENT_POINTS' });
    await expect(httpPoints('http://api.test', HMAC_KEY, (async () => new Response('<html>', { status: 502 })) as never).invoice(9, 'pack_5')).rejects.toThrow(/HTTP 502/);
    expect(new PointsError('X').code).toBe('X');
  });
  it('the Telegram adapter sends the friend picker as a one-time keyboard with request_users (one real person)', async () => {
    const calls: unknown[][] = [];
    const tgp = grammyTelegram({ sendMessage: async (...a: unknown[]) => { calls.push(a); return {}; } } as never);
    await tgp.sendUserPicker(1, 'pick', 'Pick', 25);
    expect(calls[0]).toEqual([1, 'pick', { reply_markup: { keyboard: [[{ text: 'Pick', request_users: { request_id: 25, user_is_bot: false, max_quantity: 1, request_name: true } }]], resize_keyboard: true, one_time_keyboard: true } }]);
  });
});
