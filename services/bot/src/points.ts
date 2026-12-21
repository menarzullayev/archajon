// ARCHA.62: the points screens in the chat. Every screen EDITS the message the button was pressed on (a caption when it is the first message's
// animation), so the chat never fills up; "← Orqaga" goes one level up, the home screen goes back to /start. Money is the ledger's: the bot
// only asks the API (PointsPort) and shows the answer. Texts are in shared i18n (7 languages).
import { randomUUID } from 'node:crypto';
import type { Bot, Context } from 'grammy';
import { MARATHON_PRIZES, POINT_COSTS, POINT_EARN, POINT_PACKS, PRO_POINTS, SEND_POINTS_DAILY_LIMIT, findPack } from '@archajon/shared';
import { t, type Key, type Lang } from './i18n.js';
import { pagerRow } from './pager.js';
import { PointsError, type Button, type ChatSpendItem, type MarathonKind, type PointsPort, type TelegramPort } from './ports.js';

export interface PointsCtx {
  points: PointsPort;
  tg: TelegramPort;
  langOf: (ctx: Context) => Lang;
  /** rewrites the message a button was pressed on; false = Telegram refuses (too old) */
  editHere: (ctx: Context, text: string, buttons: Button[][]) => Promise<boolean>;
  reply: (ctx: Context, text: string, buttons?: Button[][]) => Promise<void>;
  /** the Mini App link (optionally with a start parameter) */
  app: (param?: string) => string;
  /** the bot's own link (https://t.me/<username>): gift links are opened there with /start g_<code> */
  botLink: string;
  /** decision 102 B: whether the person already has a tree (the next step after a gift: the tree or its creation) */
  hasTree?: (uid: number) => Promise<boolean>;
}

const SEND_AMOUNTS = [1, 5, 10, 25, 50] as const;
/** What the chat itself sells; short code in the button -> ledger item. */
const CHAT_ITEMS: Record<string, { item: ChatSpendItem; name: Key; cost: number }> = {
  pro: { item: PRO_POINTS.id, name: 'ptsItemPro', cost: PRO_POINTS.points },
  tree: { item: 'all_tree_designs', name: 'ptsItemAllTree', cost: POINT_COSTS.all_tree_designs },
  card: { item: 'all_card_designs', name: 'ptsItemAllCard', cost: POINT_COSTS.all_card_designs },
};
/** The rest needs a design / a letter / a photo to point at, so it opens in the Mini App (no points are taken here). */
// decision 75: order is Pro and designs (chat, then app), greetings/video/AI, letters
const APP_ITEMS: { name: Key; cost: number }[] = [
  { name: 'ptsItemDesign', cost: POINT_COSTS.design }, { name: 'ptsItem3d', cost: POINT_COSTS.premium_3d_design },
  { name: 'ptsItemVideo', cost: POINT_COSTS.video_greeting }, { name: 'ptsItemAiImage', cost: POINT_COSTS.ai_image }, { name: 'ptsItemAiVideo', cost: POINT_COSTS.ai_video },
  { name: 'ptsItemLetter', cost: POINT_COSTS.letter_unlock },
];

export type Screen = { text: string; buttons: Button[][] };
const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (m, k: string) => (k in v ? String(v[k]) : m));

/** Every points screen as a plain function of (language, person): the chat handlers below and the admin's /demo (decision 49, with a stub port) build them the same way. */
export function pointsScreens(c: Pick<PointsCtx, 'points' | 'app' | 'botLink' | 'hasTree'>) {
  const pts = (l: Lang, n: number) => `${n} ${t(l, 'ptsUnit')}`;
  const back = (l: Lang, to: string): Button => ({ text: t(l, 'btnBack'), callbackData: to });
  const invite = (l: Lang): Button => ({ text: t(l, 'btnInvite'), switchInline: 'invite' });   // decision 102 A: the inline query "invite" answers with the person's own ref link
  const foot = (l: Lang, to: string): Button[][] => [[invite(l)], [back(l, to)]];
  const date = (iso: string) => iso.slice(0, 10);
  const retry = (l: Lang, data: string, to: string): Screen['buttons'] => [[{ text: t(l, 'btnPtsRetry'), callbackData: data }], ...foot(l, to)];
  // decision 73: each pack shows its saving per point against the smallest pack; the one with the biggest saving is marked and green
  const packButtons = (l: Lang): Button[][] => {
    const base = POINT_PACKS[0].stars / POINT_PACKS[0].points;
    const pct = POINT_PACKS.map((p) => Math.round((1 - p.stars / p.points / base) * 100));
    const best = pct.indexOf(Math.max(...pct));
    return POINT_PACKS.map((p, i): Button[] => {
      const pack = fill(t(l, 'btnPtsPack'), { points: p.points, stars: p.stars });
      const text = pct[i]! > 0 ? fill(t(l, 'btnPtsPackSave'), { p: pack, pct: pct[i]! }) : pack;
      return [i === best && pct[i]! > 0
        ? { text: `${text} ${t(l, 'ptsBestValue')}`, callbackData: `pts:pack:${p.id}`, style: 'success' }
        : { text, callbackData: `pts:pack:${p.id}` }];
    });
  };
  const earnHint = (l: Lang) => fill(t(l, 'ptsEarnHint'), { ref: POINT_EARN.referral });
  const place = (l: Lang, me: { rank: number; score: number } | null) => (me ? fill(t(l, 'ptsMyPlace'), { rank: me.rank, score: me.score }) : t(l, 'ptsNoPlace'));

  async function home(l: Lang, uid: number): Promise<Screen> {
    const h = await c.points.home(uid);
    // decision 71: one pack per line; at 0 points the screen says how to earn them and the invite button is the green one
    const prices = `${t(l, 'ptsPricesLabel')}\n${POINT_PACKS.map((p) => `• ${pts(l, p.points)} — ${p.stars} ⭐`).join('\n')}`;
    const pro = h.pro.active && h.pro.until ? fill(t(l, 'ptsProOn'), { date: date(h.pro.until) }) : t(l, 'ptsProOff');
    const b = (key: Key, data: string): Button => ({ text: t(l, key), callbackData: data });
    const empty = h.balance === 0;
    return {
      text: fill(t(l, 'ptsHome'), { bal: pts(l, h.balance), n: h.referral.count, pts: pts(l, h.referral.points), pro, prices, earn: empty ? `\n\n${earnHint(l)}` : '' }),
      buttons: [
        // decision 72: at 0 points the green invite button is the first row, otherwise it stays above "back"
        ...(empty ? [[{ ...invite(l), style: 'success' as const }]] : []),
        [b('btnPtsSpend', 'pts:spend'), b('btnPtsBuy', 'pts:packs')], [{ text: fill(t(l, 'btnPtsSendBal'), { n: String(h.balance) }), callbackData: 'pts:send' }, b('btnPtsMarathon', 'pts:mar')], [b('btnPtsRating', 'pts:rate:g:1'), b('btnPtsRules', 'pts:rules')],
        ...(empty ? [] : [[invite(l)]]), [back(l, 'pts:back')]],
    };
  }

  async function spendList(l: Lang, uid: number): Promise<Screen> {
    const h = await c.points.home(uid);
    const empty = h.balance === 0;
    const chat = Object.entries(CHAT_ITEMS).map(([code, i]): Button[] => [{ text: `${t(l, i.name)} — ${pts(l, i.cost)}`, callbackData: `pts:ask:${code}` }]);
    // decision 75: the 🔶 mark tells the person which buttons open in the app
    const app = APP_ITEMS.map((i): Button[] => [{ text: `🔶 ${t(l, i.name)} — ${pts(l, i.cost)}`, webApp: c.app('wallet') }]);
    // decision 71: with nothing to spend the list still says how to earn points
    const earn = empty ? `\n\n${earnHint(l)}` : '';
    return {
      text: `${fill(t(l, 'ptsSpendTitle'), { bal: pts(l, h.balance) })}\n\n${t(l, 'ptsSpendHint')}${earn}`,
      buttons: [
        // decision 75: at 0 points the green invite button is the first row, otherwise it stays above "back" (as in foot())
        ...(empty ? [[{ ...invite(l), style: 'success' as const }]] : []),
        ...chat, ...app,
        ...(empty ? [] : [[invite(l)]]), [back(l, 'pts:home')],
      ],
    };
  }

  async function ask(l: Lang, uid: number, code: string): Promise<Screen> {
    const i = CHAT_ITEMS[code];
    if (!i) return home(l, uid);
    const h = await c.points.home(uid);
    if (h.balance < i.cost) return { text: fill(t(l, 'ptsNoPoints'), { need: pts(l, i.cost), bal: pts(l, h.balance) }), buttons: [[{ text: t(l, 'btnPtsBuy'), callbackData: 'pts:packs' }], ...foot(l, 'pts:spend')] };
    // one fresh key per confirm screen: pressing "Ha" twice on the same screen is ONE purchase, a new screen is a new purchase
    const key = randomUUID().replaceAll('-', '').slice(0, 12);
    return { text: fill(t(l, 'ptsConfirm'), { item: t(l, i.name), cost: pts(l, i.cost), bal: pts(l, h.balance) }), buttons: [[{ text: t(l, 'btnPtsYes'), callbackData: `pts:buy:${code}:${key}` }], [back(l, 'pts:spend')]] };
  }

  async function buy(l: Lang, uid: number, code: string, key: string): Promise<Screen> {
    const i = CHAT_ITEMS[code];
    if (!i || !/^[0-9a-f]{12}$/.test(key)) return home(l, uid);
    const done: Button[][] = [[{ text: t(l, 'btnOpenMyTree'), webApp: c.app() }], ...foot(l, 'pts:spend')];
    try {
      const r = await c.points.spend(uid, i.item, key);
      const text = i.item === PRO_POINTS.id && r.proUntil
        ? fill(t(l, 'ptsBoughtPro'), { date: date(r.proUntil), bal: pts(l, r.balance) })
        : fill(t(l, 'ptsBought'), { item: t(l, i.name), bal: pts(l, r.balance) });
      return { text, buttons: done };
    } catch (e) {
      if (e instanceof PointsError) {
        if (e.code === 'ALREADY_OWNED') return { text: t(l, 'ptsOwned'), buttons: done };
        if (e.code === 'PRO_SUBSCRIPTION_ACTIVE') return { text: t(l, 'ptsProActive'), buttons: foot(l, 'pts:spend') };
        if (e.code === 'INSUFFICIENT_POINTS') return ask(l, uid, code);
      }
      throw e;
    }
  }

  function packs(l: Lang): Screen {
    return {
      text: t(l, 'ptsBuyTitle'),
      buttons: [...packButtons(l), ...foot(l, 'pts:home')],
    };
  }

  async function pack(l: Lang, uid: number, id: string): Promise<Screen> {
    if (!findPack(id)) return packs(l);
    const inv = await c.points.invoice(uid, id);
    return { text: fill(t(l, 'ptsPayTitle'), { points: inv.points, stars: inv.stars }), buttons: [[{ text: fill(t(l, 'btnPtsPay'), { stars: inv.stars }), url: inv.link, style: 'primary' }], ...foot(l, 'pts:packs')] };
  }

  async function sendMenu(l: Lang, uid: number): Promise<Screen> {
    const h = await c.points.home(uid);
    // decision 78: with nothing to send there are no amount buttons; only the amounts the balance covers are offered
    if (h.balance === 0) return { text: `${t(l, 'ptsSendNone')}\n\n${earnHint(l)}`, buttons: [[{ ...invite(l), style: 'success' as const }], [back(l, 'pts:home')]] };
    const amounts = SEND_AMOUNTS.filter((n) => n <= h.balance);
    return {
      text: fill(t(l, 'ptsSendTitle'), { bal: pts(l, h.balance), limit: pts(l, SEND_POINTS_DAILY_LIMIT) }),
      buttons: [amounts.map((n): Button => ({ text: pts(l, n), callbackData: `pts:amt:${n}` })), ...foot(l, 'pts:home')],
    };
  }

  /** decision 92 A: the confirm screen of a gift. The key is fixed on this screen, so a double tap of "Ha" is ONE link. */
  function giftConfirm(l: Lang, n: number): Screen {
    const key = randomUUID().replaceAll('-', '').slice(0, 12);
    return { text: fill(t(l, 'ptsSendConfirmGift'), { n: pts(l, n) }), buttons: [[{ text: t(l, 'btnPtsGiftYes'), callbackData: `pts:gok:${n}:${key}`, style: 'success' }], [{ text: t(l, 'btnPtsSendCancel'), callbackData: 'pts:send' }]] };
  }

  /** The link to forward: the bot's own link with the gift code. The first other person to open it gets the points. The key is fixed on the confirm screen. */
  async function gift(l: Lang, uid: number, n: number, key: string): Promise<Screen> {
    const next: Button[][] = [[{ text: t(l, 'btnMenuPoints'), callbackData: 'pts:home' }]];
    try {
      const r = await c.points.gift(uid, n, key);
      const link = `${c.botLink}?start=g_${r.code}`;
      const share = fill(t(l, 'ptsGiftShareText'), { n: pts(l, n) });
      return { text: fill(t(l, 'ptsGiftMade'), { n: pts(l, n), link }), buttons: [[{ text: t(l, 'btnPtsGiftShare'), url: `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(share)}`, style: 'success' }], [{ text: t(l, 'btnPtsGiftCopy'), copyText: link }], ...next] };
    } catch (e) {
      if (!(e instanceof PointsError)) throw e;   // the retry screen repeats this same press, with the same key
      const bal = e.code === 'INSUFFICIENT_POINTS' ? await c.points.home(uid).then((h) => pts(l, h.balance), () => '—') : '';
      const text = e.code === 'INSUFFICIENT_POINTS' ? fill(t(l, 'ptsNoPoints'), { need: pts(l, n), bal })
        : e.code === 'TRANSFER_DAILY_LIMIT' ? fill(t(l, 'ptsSendLimit'), { limit: pts(l, SEND_POINTS_DAILY_LIMIT) })
        : e.code === 'MAINTENANCE' ? t(l, 'errMaintenance')
        : e.code === 'FEATURE_PAUSED' ? t(l, 'errFeatureOff')
        : t(l, 'ptsError');
      return { text, buttons: next };
    }
  }

  /** decision 102 B: after a gift, the next step: the tree when the person has one, else making one (the Mini App opens on both). */
  async function afterGift(l: Lang, uid: number): Promise<Button[][]> {
    const tree = c.hasTree ? await c.hasTree(uid).catch(() => false) : false;
    return [[{ text: t(l, tree ? 'btnGiftGoTree' : 'btnCreate'), webApp: c.app(), style: 'success' }], [{ text: t(l, 'btnMenuPoints'), callbackData: 'pts:home' }]];
  }

  /** A friend opened a gift link: what it is worth, and "Qabul qilish". Only an open link can be claimed; the other states say why. */
  async function giftOpen(l: Lang, code: string, uid: number): Promise<Screen> {
    const home: Button[][] = [[{ text: t(l, 'btnMenuPoints'), callbackData: 'pts:home' }]];
    try {
      const g = await c.points.giftInfo(code);
      if (g.fromUserId === uid) return { text: t(l, 'ptsGiftOwn'), buttons: home };
      if (g.status === 'expired') return { text: t(l, 'ptsGiftExpired'), buttons: home };
      if (g.status === 'claimed') return g.toUserId === uid ? { text: t(l, 'ptsGiftMine'), buttons: await afterGift(l, uid) } : { text: t(l, 'ptsGiftTaken'), buttons: home };
      return { text: fill(t(l, 'ptsGiftOpen'), { n: pts(l, g.amount) }), buttons: [[{ text: t(l, 'btnPtsGiftClaim'), callbackData: `pts:claim:${code}`, style: 'success' }], ...home] };
    } catch (e) {
      const text = e instanceof PointsError && e.code === 'GIFT_NOT_FOUND' ? 'errNotFound' : e instanceof PointsError && e.code === 'MAINTENANCE' ? 'errMaintenance' : 'ptsError';
      return { text: t(l, text), buttons: home };
    }
  }

  /** Claims the link for this person (one per link: a second press is a duplicate, never a second payment). */
  async function claim(l: Lang, uid: number, code: string): Promise<Screen> {
    const home: Button[][] = [[{ text: t(l, 'btnMenuPoints'), callbackData: 'pts:home' }]];
    try {
      const r = await c.points.claimGift(uid, code);
      return { text: fill(t(l, 'ptsGiftGot'), { n: pts(l, r.amount), bal: pts(l, r.balance) }), buttons: await afterGift(l, uid) };
    } catch (e) {
      if (!(e instanceof PointsError)) throw e;
      // already taken: by this person (a second tap or an old message) or by someone else
      if (e.code === 'GIFT_CLAIMED') {
        const g = await c.points.giftInfo(code).catch(() => null);
        return g?.toUserId === uid ? { text: t(l, 'ptsGiftMine'), buttons: await afterGift(l, uid) } : { text: t(l, 'ptsGiftTaken'), buttons: home };
      }
      if (e.code === 'GIFT_SELF') return { text: t(l, 'ptsGiftOwn'), buttons: home };
      const text = e.code === 'GIFT_EXPIRED' ? t(l, 'ptsGiftExpired')
        : e.code === 'GIFT_NOT_FOUND' ? t(l, 'errNotFound')
        : e.code === 'MAINTENANCE' ? t(l, 'errMaintenance')
        : e.code === 'FEATURE_PAUSED' ? t(l, 'errFeatureOff')
        : t(l, 'ptsError');
      return { text, buttons: home };
    }
  }

  async function marathon(l: Lang, uid: number): Promise<Screen> {
    const [g, i] = await Promise.all([c.points.rating(uid, 'guesses', 1), c.points.rating(uid, 'invites', 1)]);
    const p = (n: number) => pts(l, n);
    return {
      text: fill(t(l, 'ptsMarathon'), { g: place(l, g.me), i: place(l, i.me), p1: p(MARATHON_PRIZES.first), p2: p(MARATHON_PRIZES.top3), p3: p(MARATHON_PRIZES.top10), p4: p(MARATHON_PRIZES.top100) }),
      buttons: [[{ text: t(l, 'btnPtsRating'), callbackData: 'pts:rate:g:1' }], ...foot(l, 'pts:home')],
    };
  }

  async function rating(l: Lang, uid: number, kind: MarathonKind, page: number): Promise<Screen> {
    const r = await c.points.rating(uid, kind, page);
    const tab = (k: MarathonKind, key: Key): Button => ({ text: (k === kind ? '✓ ' : '') + t(l, key), callbackData: `pts:rate:${k === 'guesses' ? 'g' : 'i'}:1` });
    const code = kind === 'guesses' ? 'g' : 'i';
    const lines = r.rows.length ? r.rows.map((x) => `${x.rank}. ${x.name} — ${x.score}${x.mine ? ' 👈' : ''}`) : [t(l, 'ptsRatingEmpty')];
    const nav = pagerRow(l, r.page - 1, r.pages, (p) => `pts:rate:${code}:${p + 1}`);   // the API counts pages from 1, the pager from 0; 10 rows a page (decision 55c)
    return {
      text: [fill(t(l, 'ptsRatingTitle'), { tab: t(l, kind === 'guesses' ? 'btnPtsTabGuess' : 'btnPtsTabInvite') }), '', ...lines, '', fill(t(l, 'ptsRatingMine'), { place: place(l, r.me) })].join('\n'),
      buttons: [[tab('guesses', 'btnPtsTabGuess'), tab('invites', 'btnPtsTabInvite')], ...(nav.length ? [nav] : []), [{ text: t(l, 'btnPtsFullRating'), webApp: c.app('top') }], ...foot(l, 'pts:home')],
    };
  }

  function rules(l: Lang): Screen {
    const p = (n: number) => pts(l, n);
    return {
      text: fill(t(l, 'ptsRules'), { ref: p(POINT_EARN.referral), p1: p(MARATHON_PRIZES.first), p2: p(MARATHON_PRIZES.top3), p3: p(MARATHON_PRIZES.top10), p4: p(MARATHON_PRIZES.top100), pro: p(PRO_POINTS.points), days: PRO_POINTS.periodSeconds / 86_400, limit: p(SEND_POINTS_DAILY_LIMIT) }),
      buttons: foot(l, 'pts:home'),
    };
  }

  return { pts, home, spendList, ask, buy, packs, pack, sendMenu, giftConfirm, gift, giftOpen, claim, marathon, rating, rules, retry, foot, invite };
}

export function registerPoints(bot: Bot, c: PointsCtx): { openGift: (ctx: Context, code: string) => Promise<void> } {
  const { pts, home, spendList, ask, buy, packs, pack, sendMenu, giftConfirm, gift, giftOpen, claim, marathon, rating, rules, retry, foot, invite } = pointsScreens(c);

  // every press: draw the screen in place; an API that is slow or down turns the same message into a short retry screen (never a new message, never a raw error)
  bot.callbackQuery(/^pts:(?!back$)/, async (ctx) => {
    const cb = ctx.callbackQuery;
    const l = c.langOf(ctx);
    const [what = '', a = '', b = ''] = cb.data.slice(4).split(':');
    try {
      if (what === 'noop') return;
      const uid = cb.from.id;
      let s: Screen;
      try {
        if (what === 'home') s = await home(l, uid);
        else if (what === 'spend') s = await spendList(l, uid);
        else if (what === 'ask') s = await ask(l, uid, a);
        else if (what === 'buy') s = await buy(l, uid, a, b);
        else if (what === 'packs') s = packs(l);
        else if (what === 'pack') s = await pack(l, uid, a);
        else if (what === 'send') s = await sendMenu(l, uid);
        else if (what === 'amt') {
          const n = Number(a);
          s = (SEND_AMOUNTS as readonly number[]).includes(n) ? giftConfirm(l, n) : await sendMenu(l, uid);
        } else if (what === 'gok') {
          // decision 92 A: "Ha, yarat" holds the points in one new link; the key of that confirm screen makes a double tap one link
          const n = Number(a);
          if (!(SEND_AMOUNTS as readonly number[]).includes(n) || !/^[0-9a-f]{12}$/.test(b)) return;
          s = await gift(l, uid, n, b);
        } else if (what === 'claim') {
          if (!/^[A-Za-z0-9_-]{12}$/.test(a)) return;
          s = await claim(l, uid, a);
        } else if (what === 'mar') s = await marathon(l, uid);
        else if (what === 'rate') {
          const page = Number(b);
          s = await rating(l, uid, a === 'i' ? 'invites' : 'guesses', Number.isInteger(page) && page >= 1 && page <= 10 ? page : 1);
        } else if (what === 'rules') s = rules(l);
        else s = await home(l, uid);
      } catch (e) {
        console.error('points screen failed:', what || 'home', e instanceof PointsError ? e.code : e instanceof Error ? e.name : 'unknown');
        const to = what === 'ask' || what === 'buy' ? 'pts:spend' : what === 'pack' ? 'pts:packs' : what === 'amt' ? 'pts:send' : 'pts:home';
        s = { text: t(l, e instanceof PointsError && e.code === 'MAINTENANCE' ? 'errMaintenance' : e instanceof PointsError && e.code === 'FEATURE_PAUSED' ? 'errFeatureOff' : 'ptsError'), buttons: retry(l, cb.data, to) };
      }
      if (cb.message && !(await c.editHere(ctx, s.text, s.buttons))) await c.reply(ctx, s.text, s.buttons);
    } finally {
      await c.tg.answerCallbackQuery(cb.id);
    }
  });

  // /ballar (the canonical name; ARCHA.65 rewrites the per-language aliases to it): the same home screen as the menu button, as a message of its own
  bot.command('ballar', async (ctx) => {
    if (ctx.chat?.type !== 'private' || !ctx.from) return;
    const l = c.langOf(ctx);
    const s = await home(l, ctx.from.id).catch((): Screen => ({ text: t(l, 'ptsError'), buttons: retry(l, 'pts:home', 'pts:back') }));
    await c.reply(ctx, s.text, s.buttons);
  });

  // decision 92 A: a gift link opened with /start g_<code> (bot.ts routes it here, in a private chat)
  return {
    openGift: async (ctx: Context, code: string) => {
      const l = c.langOf(ctx);
      const s = await giftOpen(l, code, ctx.from?.id ?? 0);
      await c.reply(ctx, s.text, s.buttons);
    },
  };
}
