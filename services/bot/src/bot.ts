import { Bot, type Context } from 'grammy';
import { z } from 'zod';
import { links } from '@archajon/shared';
import { LANGS, LANG_NAMES, pickLang, t, type Lang } from './i18n.js';
import { SUPPORT_MAX_CHARS, type SupportPort } from './support.js';
import { BlockedError, type ApiPort, type Button, type InlineResult, type LedgerPort, type PaidInput, type TelegramPort } from './ports.js';

export interface BotDeps {
  token: string;
  username: string;
  baseUrl: string;
  ledger: LedgerPort;
  api: ApiPort;
  tg: TelegramPort;
  /** Payment-support intake. Absent when FIELD_KEYS is not configured: /paysupport then only shows the instructions. */
  support?: SupportPort;
  /** Backoff between attempts to report a successful payment to the ledger. */
  payRetryDelaysMs?: number[];
}

const TreeId = z.string().uuid();
const START_SIR = /^sir_(-?\d{1,20})$/;
const START_TREE = /^tree_([0-9a-fA-F-]{36})$/;
const MAX_LANG_CACHE = 10_000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, rej) => {
    timer = setTimeout(() => rej(new Error('timeout')), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function createBot(d: BotDeps): Bot {
  // botInfo is supplied so the bot never calls getMe (webhook mode, and no network in tests).
  const bot = new Bot(d.token, {
    botInfo: { id: Number(d.token.split(':')[0]) || 1, is_bot: true, first_name: 'Archajon', username: d.username,
      can_join_groups: true, can_read_all_group_messages: false, supports_inline_queries: true,
      can_connect_to_business: false, has_main_web_app: true, has_topics_enabled: false, allows_users_to_create_topics: false } as never,
  });
  const delays = d.payRetryDelaysMs ?? [500, 2000, 5000];
  // Language chosen with /lang. In memory only: lost on restart (bot schema has no user table); see report.
  const chosen = new Map<number, Lang>();
  const langOfUser = (u: { id: number; language_code?: string | undefined } | undefined): Lang => (u && chosen.get(u.id)) || pickLang(u?.language_code);
  const langOf = (ctx: Context): Lang => langOfUser(ctx.from);
  const app = (param?: string) => links.miniApp(d.baseUrl) + (param ? `?startapp=${param}` : '');
  const botLink = `https://t.me/${d.username}`;
  const isPrivate = (ctx: Context) => ctx.chat?.type === 'private';
  const open = (ctx: Context, text: string, param?: string): Button =>
    isPrivate(ctx) ? { text, webApp: app(param), style: 'primary' } : { text, url: botLink, style: 'primary' };
  const reply = (ctx: Context, text: string, buttons?: Button[][]) => d.tg.sendMessage(ctx.chat!.id, text, buttons);

  bot.command('start', async (ctx) => {
    const l = langOf(ctx);
    const m = START_TREE.exec(String(ctx.match ?? '').trim());
    const sir = START_SIR.exec(String(ctx.match ?? '').trim());
    if (sir && isPrivate(ctx)) return reply(ctx, t(l, 'sirOpen'), [[open(ctx, t(l, 'btnSir'), `g_${sir[1]}`)]]);
    const treeId = m && TreeId.safeParse(m[1]).success ? m[1]! : null;
    if (treeId) {
      let found: unknown;
      try {
        found = await withTimeout(d.api.getTree(treeId), 700);
      } catch {
        // API slow or down: still let the user open the tree; the Mini App resolves it.
        found = { treeId };
      }
      if (found) return reply(ctx, t(l, 'startTree'), [[open(ctx, t(l, 'btnPlay'), `tree_${treeId}`)]]);
      return reply(ctx, t(l, 'treeMissing'), [[open(ctx, t(l, 'btnOpen'))]]);
    }
    // No payload, or a malformed one: plain start.
    return reply(ctx, t(l, 'start'), [[open(ctx, t(l, 'btnOpen'))]]);
  });

  // /sir in a group: the bot confirms with Telegram's own update that this person is here, then points them to the Mini App.
  bot.command('sir', async (ctx) => {
    const l = langOf(ctx);
    if (isPrivate(ctx) || !ctx.from || !ctx.chat) return reply(ctx, t(l, 'sirPrivate'));
    try {
      await withTimeout(d.api.confirmMember(ctx.chat.id, ctx.from.id, 'title' in ctx.chat ? ctx.chat.title : undefined, true), 3000);
    } catch {
      return reply(ctx, t(l, 'tempError'));
    }
    return reply(ctx, t(l, 'sirGroup'), [[{ text: t(l, 'btnSir'), url: `${botLink}?start=sir_${ctx.chat.id}`, style: 'primary' }]]);
  });
  // Joins and leaves reach the bot only when the webhook allows `chat_member` updates (ALLOWED_UPDATES in webhook.ts).
  bot.on('chat_member', async (ctx) => {
    const u = ctx.chatMember;
    const st = u.new_chat_member.status;
    const present = st === 'member' || st === 'administrator' || st === 'creator' || (st === 'restricted' && u.new_chat_member.is_member);
    try { await d.api.confirmMember(ctx.chat.id, u.new_chat_member.user.id, 'title' in ctx.chat ? ctx.chat.title : undefined, present); } catch { /* the next /sir confirms again */ }
  });

  bot.command('archa', async (ctx) => {
    const l = langOf(ctx);
    let tree = null;
    try {
      tree = ctx.from ? await withTimeout(d.api.getTreeByOwner(ctx.from.id), 700) : null;
    } catch {
      return reply(ctx, t(l, 'tempError'));
    }
    if (!tree) return reply(ctx, t(l, 'archaNone'), [[open(ctx, t(l, 'btnCreate'))]]);
    return reply(ctx, t(l, 'archa'), [[open(ctx, t(l, 'btnOpen'))], [{ text: t(l, 'btnShare'), switchInline: '' }]]);
  });

  const simple = (cmd: string, key: 'top' | 'karta' | 'video' | 'maktub', btn: 'btnTop' | 'btnCard' | 'btnVideo' | 'btnLetters', param: string) =>
    bot.command(cmd, (ctx) => reply(ctx, t(langOf(ctx), key), [[open(ctx, t(langOf(ctx), btn), param)]]));
  simple('top', 'top', 'btnTop', 'top');
  simple('karta', 'karta', 'btnCard', 'card');
  simple('video', 'video', 'btnVideo', 'video');
  simple('maktub', 'maktub', 'btnLetters', 'letters');

  bot.command('qorbobo', (ctx) => {
    const l = langOf(ctx);
    if (isPrivate(ctx)) return reply(ctx, t(l, 'qorboboPrivate'), [[{ text: t(l, 'btnQorbobo'), url: `${botLink}?startgroup=qorbobo` }]]);
    // The game itself lives in the api service; the bot only hands over to the bot chat.
    return reply(ctx, t(l, 'qorbobo'), [[{ text: t(l, 'btnQorbobo'), url: `${botLink}?start=qorbobo`, style: 'success' }]]);
  });

  bot.command('lang', (ctx) => {
    const rows: Button[][] = LANGS.map((c) => [{ text: LANG_NAMES[c], callbackData: `lang:${c}` }]);
    return reply(ctx, t(langOf(ctx), 'lang'), rows);
  });
  bot.command('help', (ctx) => reply(ctx, t(langOf(ctx), 'help')));
  bot.command('paysupport', async (ctx) => {
    if (!d.support || !isPrivate(ctx) || !ctx.from) return reply(ctx, t(langOf(ctx), 'paysupport'));
    await d.support.begin(ctx.from.id);
    return reply(ctx, t(langOf(ctx), 'supportAsk'));
  });
  bot.command('cancel', async (ctx) => {
    if (d.support && isPrivate(ctx) && ctx.from && await d.support.cancel(ctx.from.id)) return reply(ctx, t(langOf(ctx), 'supportCancelled'));
    return reply(ctx, t(langOf(ctx), 'unknown'));
  });
  bot.command('privacy', (ctx) => {
    const l = langOf(ctx);
    const url = `${d.baseUrl}/privacy`;
    return reply(ctx, `${t(l, 'privacy')} ${url}`, [[{ text: t(l, 'btnPrivacy'), url }]]);
  });

  bot.on('callback_query:data', async (ctx) => {
    const cb = ctx.callbackQuery;
    let text: string | undefined;
    try {
      const m = /^lang:([a-z]{2})$/.exec(cb.data);
      if (m && (LANGS as readonly string[]).includes(m[1]!)) {
        const l = m[1] as Lang;
        if (chosen.size >= MAX_LANG_CACHE) chosen.clear();
        chosen.set(cb.from.id, l);
        text = t(l, 'langSet');
      }
    } finally {
      // Always answer, otherwise the client spinner hangs.
      await d.tg.answerCallbackQuery(cb.id, text);
    }
  });
  // Any other callback (e.g. a stale button) must still be answered.
  bot.on('callback_query', (ctx) => d.tg.answerCallbackQuery(ctx.callbackQuery.id));

  bot.on('pre_checkout_query', async (ctx) => {
    const q = ctx.preCheckoutQuery;
    const l = langOfUser(q.from);
    try {
      const r = await withTimeout(
        d.ledger.preCheckout({ userId: q.from.id, invoicePayload: q.invoice_payload, totalAmount: q.total_amount, currency: q.currency }), 8000);
      if (r.ok) await d.tg.answerPreCheckoutQuery(q.id, true);
      else await d.tg.answerPreCheckoutQuery(q.id, false, r.error);
    } catch {
      // Ledger down or slow: refuse safely, the user can retry.
      await d.tg.answerPreCheckoutQuery(q.id, false, t(l, 'preCheckoutError'));
    }
  });

  bot.on('message:successful_payment', async (ctx) => {
    const p = ctx.message.successful_payment;
    const l = langOf(ctx);
    const input: PaidInput = {
      userId: ctx.from.id, telegramChargeId: p.telegram_payment_charge_id,
      ...(p.provider_payment_charge_id ? { providerChargeId: p.provider_payment_charge_id } : {}),
      invoicePayload: p.invoice_payload, totalAmount: p.total_amount,
      ...(p.subscription_expiration_date ? { subscriptionExpirationDate: p.subscription_expiration_date } : {}),
      ...(p.is_recurring ? { isRecurring: true } : {}),
    };
    for (let i = 0; ; i++) {
      try {
        await d.ledger.paid(input);
        return void (await reply(ctx, t(l, 'paidThanks')));
      } catch {
        if (i >= delays.length) break;
        await sleep(delays[i]!);
      }
    }
    // Telegram will not redeliver. The log line carries everything the ledger needs, so an operator can replay it with scripts/replay-paid.ts (the ledger is idempotent).
    console.error('ledger paid failed after retries; replay with scripts/replay-paid.ts:', JSON.stringify(input));
    await reply(ctx, t(l, 'payDelayed'));
  });

  bot.on('inline_query', async (ctx) => {
    const q = ctx.inlineQuery;
    const l = langOfUser(q.from);
    let tree = null;
    try {
      tree = await withTimeout(d.api.getTreeByOwner(q.from.id), 2000);
    } catch {
      // fall through to the invite-to-create result
    }
    const results: InlineResult[] = tree
      ? (() => {
          const url = links.tree(d.username, tree.treeId);
          return [{ id: `tree-${tree.treeId}`, title: t(l, 'inlineShareTitle'), text: `${t(l, 'inlineShareText')}\n${url}`,
            buttons: [[{ text: t(l, 'btnPlay'), url, style: 'primary' as const }]] }];
        })()
      : [{ id: 'create', title: t(l, 'inlineCreateTitle'), text: `${t(l, 'inlineCreateText')}\n${botLink}`,
          buttons: [[{ text: t(l, 'btnCreate'), url: botLink, style: 'primary' as const }]] }];
    await d.tg.answerInlineQuery(q.id, results, 5);
  });

  // Anything left that looks like a command (private chat only: in groups it may be meant for another bot).
  bot.on('message:text', async (ctx) => {
    if (!isPrivate(ctx)) return;
    const text = ctx.message.text;
    if (text.startsWith('/')) return reply(ctx, t(langOf(ctx), 'unknown'));
    if (d.support && await d.support.pending(ctx.from.id)) {
      if (text.length > SUPPORT_MAX_CHARS) return reply(ctx, t(langOf(ctx), 'tempError'));
      const ticket = await d.support.submit(ctx.from.id, text);
      return reply(ctx, t(langOf(ctx), ticket === null ? 'supportLimit' : 'supportSaved'));
    }
  });

  bot.catch((err) => {
    if (err.error instanceof BlockedError) return;
    // Class name only: messages from fetch/grammY can embed the bot token URL.
    console.error('bot handler error:', err.error instanceof Error ? err.error.name : 'unknown');
  });
  return bot;
}
