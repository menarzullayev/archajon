import { Bot, type Context } from 'grammy';
import { z } from 'zod';
import { reportBotError } from './error-report.js';
import { DEFAULT_ZONE, ct, links, nextWish, tn, type FunnelEventName } from '@archajon/shared';
import { LANGS, LANG_FLAGS, LANG_NAMES, t, type Lang } from './i18n.js';
import { SUPPORT_MAX_CHARS, type SupportPort } from './support.js';
import { BlockedError, type ApiPort, type Button, type InlineResult, type LedgerPort, type PaidInput, type DraftPort, type PayQueuePort, type PointsPort, type StatePort, type TelegramPort, type UserStatus } from './ports.js';
import { registerPoints } from './points.js';
import { memoryState } from './state.js';
import { memoryDrafts } from './drafts.js';
import { registerLetters } from './letters.js';
import { memoryPayQueue } from './pay-queue.js';
import { registerAdminCommands } from './admin.js';
import { aliasCommands } from './commands.js';
import type { AdminPort } from './admin-port.js';
import { cardPaidNotice, registerCard } from './card.js';
import type { CardDeps } from './card-ports.js';
import type { BannerStore } from './banner.js';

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
  /** Durable queue for payments the ledger could not take at once (bot.pending_payments). Absent: process memory only (tests); production passes pgPayQueue. */
  payQueue?: PayQueuePort;
  /** The bot's own memory (language, /stop switch, command rate limit). Absent: process memory only (tests); production passes pgState. */
  state?: StatePort;
  /** ARCHA.63: the letter a person is writing in the chat (bot.user_state). Absent: process memory only (tests); production passes pgDrafts. */
  drafts?: DraftPort;
  /** ARCHA.32: Telegram file_id or https URL of the first-message animation. Absent: text only. */
  startAnimation?: string;
  /** Owner 2026-12-20: the per-language, per-day brand banners (bannerStore over START_BANNER_DIR); used before startAnimation. */
  banners?: BannerStore;
  /** ARCHA.62: the points screens in the chat (home, spend, buy, send, marathon, rating, rules). Absent: "🎯 Ballarim" opens the Mini App wallet as before. */
  points?: PointsPort;
  /** ARCHA.30 A2: the owner's admin commands and buttons. Absent: the admin tools do not exist in this bot. */
  admin?: { ownerId: number; port: AdminPort };
  /** ARCHA.61: the greeting card made inside the chat. Absent: /karta only opens the Mini App. */
  card?: CardDeps;
  /** Commands one person may send per minute (default COMMANDS_PER_MINUTE = 10). Only tests change it. */
  commandsPerMinute?: number;
  /** Clock for the New Year countdown and the players cache. Only tests change it. */
  now?: () => Date;
}

const TreeId = z.string().uuid();
const START_SIR = /^sir_(-?\d{1,20})$/;
const START_LINK_LETTER = /^mk_([A-Za-z0-9_-]{16})$/;
const START_TREE = /^tree_([0-9a-fA-F-]{36})$/;
/** ARCHA.32: commands one person may send per minute; the rest are ignored without an answer. */
export const COMMANDS_PER_MINUTE = 10;
const START_REF = /^ref_(\d{1,20})$/;
/** Marketing source (shared SOURCE_CODE rule, lowercase only): /start src_<code>. ref_<id> counts as the source 'ref' (the id is never stored). */
const START_SRC = /^src_([a-z0-9_]{1,32})$/;
const STATUS_TIMEOUT_MS = 700;
/** ARCHA.57 G4: the news channel (url button). */
export const NEWS_URL = 'https://t.me/archajon_news';
/** ARCHA.57 G2: the players count is shown only above this, and asked of the API at most this often. */
export const PLAYERS_MIN_SHOWN = 1000;
export const PLAYERS_CACHE_MS = 10 * 60_000;
/** ARCHA.57 G3: the countdown shows from 45 days out up to 30 Dec (hidden from 31 Dec 00:00); the zone of a person without a stored one is Tashkent. */
export const COUNTDOWN_MAX_DAYS = 45;
const DAY_MS = 86_400_000;

/** ARCHA.57 G1: the Telegram first name as plain text: control characters and runs of spaces collapsed, at most 32 characters (not UTF-16 halves). */
export function greetingName(first: string | undefined): string | null {
  const n = [...(first ?? '').replace(/[\p{C}\s]+/gu, ' ').trim()].slice(0, 32).join('').trim();
  return n || null;
}
/** ARCHA.57 G3: whole days from the person's local today to 1 January; null outside the window or for a bad zone. `now` is injected for tests. */
export function daysToNewYear(now: Date, zone: string | null | undefined): number | null {
  let parts: Intl.DateTimeFormatPart[];
  try { parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone || DEFAULT_ZONE, year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(now); }
  catch { return daysToNewYear(now, DEFAULT_ZONE); }
  const [y, m, day] = (['year', 'month', 'day'] as const).map((k) => Number(parts.find((p) => p.type === k)!.value)) as [number, number, number];
  const days = Math.round((Date.UTC(y + 1, 0, 1) - Date.UTC(y, m - 1, day)) / DAY_MS);
  return days >= 2 && days <= COUNTDOWN_MAX_DAYS ? days : null;
}

/** Days and hours left until 1 January 00:00 in the default zone (UTC+5, no DST); both 0 once the new year has come. `now` is injected for tests. */
export function newYearLeft(now: Date): { d: number; h: number } {
  const local = new Date(now.getTime() + 5 * 3_600_000);
  const target = Date.UTC(local.getUTCFullYear() + 1, 0, 1) - 5 * 3_600_000;
  const ms = Math.max(0, target - now.getTime());
  return { d: Math.floor(ms / DAY_MS), h: Math.floor((ms % DAY_MS) / 3_600_000) };
}

/** The queue worker leaves a fresh payment alone this long: the handler is still trying inline (up to 3 x 15 s ledger timeout plus the backoff). */
const PAY_GRACE_SECONDS = 60;
/** A banned person may still read the policy and the help: nothing else. */
const BANNED_COMMANDS = new Set(['privacy', 'help']);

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
  const state = d.state ?? memoryState();
  const queue = d.payQueue ?? memoryPayQueue();
  // ARCHA.32: everyone sees Uzbek first; the language a person chooses is stored (bot.user_state) and loaded once per update by the middleware below.
  const loaded = new WeakMap<object, Lang>();
  const statusSeen = new WeakMap<object, UserStatus>();
  const langOf = (ctx: Context): Lang => loaded.get(ctx.update) ?? 'uz';
  const track = (userId: number, name: FunnelEventName, props: Record<string, unknown> = {}) => { void d.api.track(userId, name, props).catch(() => {}); };
  const app = (param?: string) => links.miniApp(d.baseUrl) + (param ? `?startapp=${param}` : '');
  const botLink = `https://t.me/${d.username}`;
  const isPrivate = (ctx: Context) => ctx.chat?.type === 'private';
  const open = (ctx: Context, text: string, param?: string): Button =>
    isPrivate(ctx) ? { text, webApp: app(param), style: 'primary' } : { text, url: botLink, style: 'primary' };
  const reply = (ctx: Context, text: string, buttons?: Button[][]) => d.tg.sendMessage(ctx.chat!.id, text, buttons);
  const appealButton = (ctx: Context, l: Lang): Button => ({ ...open(ctx, t(l, 'btnAppeal'), 'appeal') });

  bot.use(aliasCommands);   // ARCHA.65: /yolka, /tree, /agac ... reach the canonical handlers

  // ---- gates, in this order: bots, the command limit, the stored language, the ban ----
  bot.use(async (ctx, next) => {
    if (ctx.from?.is_bot) return;   // ARCHA.32: another bot is never answered
    const text = ctx.message?.text;
    const isOwner = ctx.from?.id === d.admin?.ownerId;   // the owner is not rate limited or ban-checked in chat: the API decides what the owner may do
    if (ctx.from && text?.startsWith('/') && !isOwner) {
      // fail open: a broken rate-limit table must not silence the bot
      const ok = await state.hit(`cmd:${ctx.from.id}`, 60, d.commandsPerMinute ?? COMMANDS_PER_MINUTE).catch(() => true);
      if (!ok) return;   // the 11th command in a minute: ignored, no answer
    }
    if (ctx.from) loaded.set(ctx.update, await state.get(ctx.from.id).then((s) => s.lang ?? 'uz', () => 'uz' as Lang));
    // ARCHA.32: a banned person gets one short neutral message and may only use /privacy, /help and the appeal button (the Mini App)
    const isCommand = !!ctx.from && !!text?.startsWith('/');
    const isButton = !!ctx.callbackQuery && ctx.chat?.type === 'private';
    if (ctx.from && !isOwner && (isCommand || isButton)) {
      const cmd = isCommand ? /^\/([a-z_]+)/i.exec(text!)?.[1]?.toLowerCase() : undefined;
      if (!(cmd && BANNED_COMMANDS.has(cmd))) {
        // fail open: if the API is down a ban is not enforced in chat (the Mini App and payments enforce it themselves)
        const st = await withTimeout(d.api.userStatus(ctx.from.id), STATUS_TIMEOUT_MS).catch(() => null);
        if (st) statusSeen.set(ctx.update, st);   // /start reuses it instead of asking the API twice
        if (st?.banned) {
          if (ctx.callbackQuery) return void (await d.tg.answerCallbackQuery(ctx.callbackQuery.id));
          if (ctx.chat?.type !== 'private') return;   // in a group a banned person simply gets no answer
          return void (await reply(ctx, t(langOf(ctx), 'bannedShort'), [[appealButton(ctx, langOf(ctx))]]));
        }
      }
    }
    await next();
  });

  if (d.admin) {
    registerAdminCommands(bot, { ownerId: d.admin.ownerId, admin: d.admin.port, send: (chatId, text, buttons) => d.tg.sendMessage(chatId, text, buttons), answer: (id, text) => d.tg.answerCallbackQuery(id, text), langOf });
  }

  /** ARCHA.56: one "🌐 Language: <current>" button on the first message; it turns the message's buttons into the language list in place. */
  const langMenuButton = (l: Lang): Button => ({ text: t(l, 'btnLangMenu').replace('{lang}', LANG_NAMES[l]).replace('🌐', LANG_FLAGS[l]),   // ARCHA.59: the current language's flag instead of the globe
    callbackData: 'lang:menu' });
  /** ARCHA.58: one selector for /start (`:s` = shown on the first message, ends with "Orqaga") and /lang (ends with "Yopish"): 2 columns, the current one ticked, Arabic alone on the last row. */
  const langList = (l: Lang, onStart: boolean): Button[][] => {
    const all = LANGS.map((c) => ({ text: `${LANG_FLAGS[c]} ${c === l ? '✓ ' : ''}${LANG_NAMES[c]}`,   // ARCHA.59: the flag leads so it can become the button's custom emoji icon
      callbackData: onStart ? `lang:${c}:s` : `lang:${c}` }));
    return [all.slice(0, 2), all.slice(2, 4), all.slice(4, 6), all.slice(6), [onStart ? { text: t(l, 'btnBack'), callbackData: 'lang:back' } : { text: t(l, 'btnClose'), callbackData: 'lang:close' }]].filter((r) => r.length > 0);
  };
  /** ARCHA.58: rewrites the message a button was pressed on (its caption when it is the animation). false = it cannot be edited. */
  const editHere = (ctx: Context, text: string, buttons: Button[][]): Promise<boolean> => {
    const m = ctx.callbackQuery?.message;
    if (!m) return Promise.resolve(false);
    return d.tg.editMessage(m.chat.id, m.message_id, text, buttons, !('text' in m && typeof m.text === 'string'));
  };
  // ARCHA.63: the wishes box in the chat (status message, lists, writing a letter, opening early)
  const drafts = d.drafts ?? memoryDrafts();
  const lettersUi = registerLetters(bot, {
    api: d.api.letters, drafts, tg: d.tg, now: () => (d.now ? d.now() : new Date()), langOf, editHere, open, isPrivate, botLink, baseUrl: d.baseUrl,
    reply: (ctx, text, buttons) => reply(ctx, text, buttons),
    zoneOf: async (ctx) => (statusSeen.get(ctx.update) ?? (ctx.from ? await withTimeout(d.api.userStatus(ctx.from.id), STATUS_TIMEOUT_MS).catch(() => null) : null))?.timezone ?? null,
  });
  // ARCHA.57 G2: the real players count, asked of the API at most every 10 minutes (a failure keeps the last known value)
  let players: { n: number | null; at: number } = { n: null, at: 0 };
  const now = () => (d.now ? d.now() : new Date());
  // ARCHA.61: the card flow (/karta, the menu button, the `start=card` link, its buttons and the name it waits for) is registered before the generic handlers below
  const card = d.card ? registerCard(bot, {
    deps: d.card, langOf, botLink, now, rand: Math.random, sleep,
    answer: (id, text) => d.tg.answerCallbackQuery(id, text),
    walletButton: (l) => ({ text: ct(l).btnWallet, webApp: app('wallet') }),
    ...(d.support ? { cancelSupport: (id: number) => d.support!.cancel(id) } : {}),
  }) : null;
  async function playersCount(): Promise<number | null> {
    if (now().getTime() - players.at < PLAYERS_CACHE_MS) return players.n;
    players = { n: players.n, at: now().getTime() };   // set first: a slow API is asked once per window, not once per /start
    try { players = { n: await withTimeout(d.api.playersCount(), STATUS_TIMEOUT_MS), at: players.at }; } catch { /* keep the old value */ }
    return players.n;
  }
  /** ARCHA.57 G4+G5: the same menu for everybody; `main` is the state button(s) from ARCHA.56. */
  const menu = (l: Lang, main: Button[][]): Button[][] => [
    ...main,
    ...(d.card ? [[{ text: ct(l).menuCard, callbackData: 'c:new' }]] : []),
    [{ text: t(l, 'btnMenuLetters'), callbackData: 'lt:home' }, d.points ? { text: t(l, 'btnMenuPoints'), callbackData: 'pts:home' } : { text: t(l, 'btnMenuPoints'), webApp: app('wallet') }],
    [{ text: t(l, 'btnMenuGroup'), callbackData: 'group' }, { text: t(l, 'btnMenuNews'), url: NEWS_URL }],
    [{ text: t(l, 'btnHow'), callbackData: 'how' }, langMenuButton(l)],
  ];
  /**
   * ARCHA.56: what /start says depends on where the person is: a new person gets the pitch; someone who opened the Mini App but has no tree
   * is asked to finish it; a tree nobody answered yet asks to invite friends; a tree with answers shows how many came in.
   * ARCHA.57: the text opens with "Salom, <name>!", may end with the players count (> 1 000) and the days to New Year; the menu is the same for everybody.
   * The API is asked at most twice (700 ms each); if it is slow or down the person simply gets the pitch, never an error.
   */
  async function startView(ctx: Context, l: Lang): Promise<{ text: string; buttons: Button[][]; howMain: Button; hasTree: boolean; days: number | null }> {
    const uid = ctx.from?.id;
    let body = t(l, 'startPitch');
    // owner 2026-12-20: the button that starts the game is green (success), alone in the first row
    let main: Button[][] = [[{ ...open(ctx, t(l, 'btnMakeTree')), style: 'success' }]];
    // ARCHA.60: the state button under "how it works"
    let howMain: Button = open(ctx, t(l, 'btnMakeTree'));
    let tree: Awaited<ReturnType<ApiPort['getTreeByOwner']>> = null;
    let treeKnown = !!uid;
    if (uid) {
      try { tree = await withTimeout(d.api.getTreeByOwner(uid), STATUS_TIMEOUT_MS); } catch { treeKnown = false; }
    }
    const invite: Button = { text: t(l, 'btnInvite'), switchInline: '' };
    if (treeKnown && tree && tree.guessCount > 0) {
      body = t(l, 'startHasFriends').replace('{n}', String(tree.guessCount));
      main = [[open(ctx, t(l, 'btnOpenMyTree'))], [invite]];
      howMain = { text: t(l, 'btnHowResults'), webApp: app() };
    } else if (treeKnown && tree) {
      body = t(l, 'startTreeReady');
      main = [[{ ...invite, style: 'primary' }], [{ text: t(l, 'btnOpenMyTree'), webApp: app() }]];
      howMain = { text: t(l, 'btnHowShare'), switchInline: '' };
    } else if (treeKnown && uid) {
      const st = statusSeen.get(ctx.update) ?? await withTimeout(d.api.userStatus(uid), STATUS_TIMEOUT_MS).then((s) => s, () => null);
      if (st?.exists) { body = t(l, 'startContinue'); main = [[{ ...open(ctx, t(l, 'btnContinue')), style: 'success' }]]; howMain = open(ctx, t(l, 'btnContinue')); }
    }
    const lines: string[] = [];
    const name = greetingName(ctx.from?.first_name);
    if (name) lines.push(t(l, 'startHello').replace('{name}', name), '');
    lines.push(body);
    const extra: string[] = [];
    const n = await playersCount();
    if (n !== null && n > PLAYERS_MIN_SHOWN) extra.push(tn(l, 'startPlayers', n).replace('{n}', String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0')));
    const days = daysToNewYear(now(), statusSeen.get(ctx.update)?.timezone);
    if (days !== null) extra.push(tn(l, 'startCountdown', days).replace('{n}', String(days)));
    if (extra.length) lines.push('', ...extra);
    return { text: lines.join('\n'), buttons: menu(l, main), howMain, hasTree: !!tree, days };
  }
  /** The first message (private chat): the state-aware text and buttons, as the animation's caption when one is configured. */
  async function sendFirst(ctx: Context, l: Lang) {
    const { text, buttons, hasTree, days } = await startView(ctx, l);
    const chatId = ctx.chat!.id;
    // the menu button left of the composer: "Make a tree" until the person has one, then "My tree", in their language; cosmetic, so a failure is ignored
    void d.tg.setMenuButton(chatId, t(l, hasTree ? 'menuButton' : 'menuButtonNew'), app()).catch(() => {});
    const banner = d.banners?.pick(l, days) ?? null;
    const animation = banner?.animation ?? d.startAnimation;
    if (animation) {
      try {
        const fileId = await d.tg.sendAnimation(chatId, animation, text, buttons);
        if (banner && !banner.cached && fileId) d.banners!.remember(banner.key, fileId);   // later sends reuse the upload
        return;
      } catch (e) {
        if (e instanceof BlockedError) throw e;
        if (banner?.cached) d.banners!.forget(banner.key);   // a stale file_id: the next send uploads the file again
        // the animation is a nice-to-have: any other failure falls back to the text-only message
      }
    }
    return d.tg.sendMessage(chatId, text, buttons);
  }

  bot.command('start', async (ctx) => {
    const l = langOf(ctx);
    const arg = String(ctx.match ?? '').trim();
    const m = START_TREE.exec(arg);
    const sir = START_SIR.exec(arg);
    const uid = ctx.from?.id;
    if (sir && isPrivate(ctx)) {
      if (uid) track(uid, 'start_pressed', { source: 'deep_link' });
      return reply(ctx, t(l, 'sirOpen'), [[open(ctx, t(l, 'btnSir'), `g_${sir[1]}`)]]);
    }
    const mk = START_LINK_LETTER.exec(arg);
    if (mk && isPrivate(ctx)) {   // letters by link: the first person who opens the link takes the letter
      if (uid) track(uid, 'start_pressed', { source: 'deep_link' });
      return lettersUi.claim(ctx, mk[1]!);
    }
    if (arg === 'card' && card && isPrivate(ctx)) return card.begin(ctx);   // ARCHA.61: the link of the group message "make the card in the bot"
    const treeId = m && TreeId.safeParse(m[1]).success ? m[1]! : null;
    if (treeId) {
      if (uid) track(uid, 'start_pressed', { source: 'deep_link' });
      let found: (Awaited<ReturnType<ApiPort['getTree']>>) | { treeId: string } | null;
      try {
        found = await withTimeout(d.api.getTree(treeId), 700);
      } catch {
        // API slow or down: still let the user open the tree; the Mini App resolves it.
        found = { treeId };
      }
      if (!found) return reply(ctx, t(l, 'treeMissing'), [[open(ctx, t(l, 'btnOpen'))]]);
      // the owner's name only when the API gave one (the owner may hide it); never a guess
      const name = 'ownerName' in found && typeof found.ownerName === 'string' && found.ownerName.trim() ? found.ownerName.trim().slice(0, 32) : null;
      return reply(ctx, name ? t(l, 'startTreeNamed').replace('{name}', name) : t(l, 'startTree'), [[open(ctx, t(l, 'btnGuess'), `tree_${treeId}`)]]);
    }
    // No payload, a referral, or a malformed one: the first message (idempotent: pressing /start again sends the same message).
    const src = START_SRC.exec(arg)?.[1] ?? (START_REF.test(arg) ? 'ref' : undefined);
    // the first start of a person keeps its source (the API ignores later ones); analytics must never hold up the reply
    if (uid && src && isPrivate(ctx)) void d.api.recordSource(uid, src).catch(() => {});
    if (uid) track(uid, 'start_pressed', { source: START_REF.test(arg) ? 'referral' : 'plain', ...(src ? { src } : {}) });
    if (!isPrivate(ctx)) return reply(ctx, t(l, 'startPitch'), [[open(ctx, t(l, 'btnMakeTree'))]]);
    return sendFirst(ctx, l);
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
  // ARCHA.63: in a private chat /maktub is the box itself; in a group it points to the Mini App as before
  bot.command('maktub', (ctx) => (isPrivate(ctx) ? lettersUi.open(ctx, false) : reply(ctx, t(langOf(ctx), 'maktub'), [[open(ctx, t(langOf(ctx), 'btnLetters'), 'letters')]])));

  bot.command('qorbobo', (ctx) => {
    const l = langOf(ctx);
    if (isPrivate(ctx)) return reply(ctx, t(l, 'qorboboPrivate'), [[{ text: t(l, 'btnPickGroup'), url: `${botLink}?startgroup=qorbobo` }]]);
    // The game itself lives in the api service; the bot only hands over to the bot chat.
    return reply(ctx, t(l, 'qorbobo'), [[{ text: t(l, 'btnQorbobo'), url: `${botLink}?start=qorbobo`, style: 'success' }]]);
  });

  bot.command('lang', (ctx) => reply(ctx, t(langOf(ctx), 'lang'), langList(langOf(ctx), false)));
  // ARCHA.60: the commands in groups; in a private chat the first button opens "how it works" in place
  const helpButtons = (l: Lang): Button[][] => [[{ text: t(l, 'btnHow'), callbackData: 'how:help' }]];
  bot.command('help', (ctx) => reply(ctx, t(langOf(ctx), 'help'), isPrivate(ctx) ? helpButtons(langOf(ctx)) : undefined));
  bot.command('paysupport', async (ctx) => {
    if (!d.support || !isPrivate(ctx) || !ctx.from) return reply(ctx, t(langOf(ctx), 'paysupport'));
    await d.support.begin(ctx.from.id);
    return reply(ctx, t(langOf(ctx), 'supportAsk'));
  });
  // W4: free-form feedback, stored and answered like a support message (topic `other`; the owner reads it with /support and answers with /reply)
  bot.command('feedback', async (ctx) => {
    if (!d.support || !isPrivate(ctx) || !ctx.from) return reply(ctx, t(langOf(ctx), 'feedbackOff'));
    await d.support.begin(ctx.from.id, 'feedback');
    return reply(ctx, t(langOf(ctx), 'feedbackAsk'));
  });
  bot.command('cancel', async (ctx) => {
    if (d.support && isPrivate(ctx) && ctx.from && await d.support.cancel(ctx.from.id)) return reply(ctx, t(langOf(ctx), 'supportCancelled'));
    if (isPrivate(ctx) && ctx.from && await drafts.clear(ctx.from.id)) return reply(ctx, t(langOf(ctx), 'ltCancelled'));
    return reply(ctx, t(langOf(ctx), 'unknown'));
  });
  bot.command('privacy', (ctx) => {
    const l = langOf(ctx);
    const url = `${d.baseUrl}/privacy/${l}`;   // the policy in the person's language (served by the API, LEGAL_DIST_DIR)
    // ARCHA.32: the policy, and where the person exports or deletes their data (in the Mini App, which has the real login)
    const rows: Button[][] = [[{ text: t(l, 'btnPrivacy'), url }]];
    if (isPrivate(ctx)) rows.push([{ text: t(l, 'btnExport'), webApp: app('export') }], [{ text: t(l, 'btnDelete'), webApp: app('delete') }]);
    return reply(ctx, `${t(l, 'privacy')} ${url}`, rows);
  });

  // ARCHA.32: /stop switches every value notification off at once; one button turns them back on
  bot.command('stop', async (ctx) => {
    if (!ctx.from) return;
    const l = langOf(ctx);
    const changed = await state.setNotifyOff(ctx.from.id, true);
    // best effort: the account (if there is one) learns it too, so no notification is even queued
    void d.api.setNotifications(ctx.from.id, false).catch(() => {});
    if (changed) track(ctx.from.id, 'notifications_opt_out');
    return reply(ctx, t(l, 'stopDone'), [[{ text: t(l, 'btnResume'), callbackData: 'notif:on' }]]);
  });

  // ARCHA.62: the points screens come BEFORE the generic callback handler (it ends the chain)
  if (d.points) registerPoints(bot, { points: d.points, tg: d.tg, langOf, editHere, reply: (ctx, text, buttons) => reply(ctx, text, buttons), app });

  bot.on('callback_query:data', async (ctx) => {
    const cb = ctx.callbackQuery;
    let text: string | undefined;
    try {
      const m = /^lang:([a-z]{2})(:s)?$/.exec(cb.data);
      if (m && (LANGS as readonly string[]).includes(m[1]!)) {
        const l = m[1] as Lang;
        await state.setLang(cb.from.id, l);
        void d.api.setLanguage(cb.from.id, l).catch(() => {});
        track(cb.from.id, 'language_changed', { lang: l });
        loaded.set(ctx.update, l);
        text = t(l, 'langSet');
        if (cb.message && isPrivate(ctx)) {
          // the menu button follows the new language in both cases (and the tree state, see sendFirst)
          void withTimeout(d.api.getTreeByOwner(cb.from.id), STATUS_TIMEOUT_MS).then((tr) => d.tg.setMenuButton(cb.from.id, t(l, tr ? 'menuButton' : 'menuButtonNew'), app())).catch(() => {});
          if (m[2]) {
            // ARCHA.58: chosen on the first message: that same message is rewritten in the new language, no new one is sent
            const v = await startView(ctx, l);
            if (!(await editHere(ctx, v.text, v.buttons))) {
              // too old to edit: the first message again, and the old one keeps no language list
              await sendFirst(ctx, l);
              await d.tg.editButtons(cb.message.chat.id, cb.message.message_id, []).catch(() => {});
            }
          } else {
            // /lang: the menu message becomes the confirmation
            await editHere(ctx, t(l, 'langSet'), []);
          }
        }
      } else if (cb.data === 'lang:close' && cb.message) {
        await d.tg.deleteMessage(cb.message.chat.id, cb.message.message_id);
      } else if (cb.data === 'lang:menu' && cb.message) {
        // ARCHA.58: the text asks for a language (the animation stays); "Orqaga" brings the first message back
        const lg = langOf(ctx);
        if (!(await editHere(ctx, t(lg, 'lang'), langList(lg, true)))) await d.tg.editButtons(cb.message.chat.id, cb.message.message_id, langList(lg, true));
      } else if ((cb.data === 'lang:back' || cb.data === 'how:back' || cb.data === 'pts:back') && cb.message) {
        const v = await startView(ctx, langOf(ctx));
        if (!(await editHere(ctx, v.text, v.buttons))) await d.tg.editButtons(cb.message.chat.id, cb.message.message_id, v.buttons);
      } else if (cb.data === 'group' && cb.message) {
        // ARCHA.57 G5: the same answer as /qorbobo in a private chat
        const lg = langOf(ctx);
        await reply(ctx, t(lg, 'qorboboPrivate'), [[{ text: t(lg, 'btnPickGroup'), url: `${botLink}?startgroup=qorbobo` }]]);
      } else if ((cb.data === 'how' || cb.data === 'how:help') && cb.message) {
        // ARCHA.60: the 5 steps replace the message in place (a repeated press changes nothing); the state button and "Orqaga" under it
        const lg = langOf(ctx);
        const v = await startView(ctx, lg);
        const back: Button = { text: t(lg, 'btnBack'), callbackData: cb.data === 'how' ? 'how:back' : 'how:helpback' };
        const rows: Button[][] = [[v.howMain], [back]];
        if (!(await editHere(ctx, t(lg, 'howText'), rows))) await reply(ctx, t(lg, 'howText'), rows);
      } else if (cb.data === 'how:helpback' && cb.message) {
        const lg = langOf(ctx);
        if (!(await editHere(ctx, t(lg, 'help'), helpButtons(lg)))) await reply(ctx, t(lg, 'help'), helpButtons(lg));
      } else if (cb.data === 'notif:on') {
        await state.setNotifyOff(cb.from.id, false);
        void d.api.setNotifications(cb.from.id, true).catch(() => {});
        text = t(langOf(ctx), 'resumeDone');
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
    const l = langOf(ctx);
    const input = { userId: q.from.id, invoicePayload: q.invoice_payload, totalAmount: q.total_amount, currency: q.currency };
    try {
      // maintenance: no money is taken, the person is told why (an API that does not answer never blocks a payment)
      if (await withTimeout(d.api.maintenance(), 3000).catch(() => false)) { await d.tg.answerPreCheckoutQuery(q.id, false, t(l, 'errMaintenance')); return; }
      const r = await withTimeout(d.ledger.preCheckout(input), 8000);
      if (r.ok) await d.tg.answerPreCheckoutQuery(q.id, true);
      else await d.tg.answerPreCheckoutQuery(q.id, false, r.error);
    } catch {
      // Ledger down or slow: refuse safely, the user can retry. Telegram allows 10 s, so this cannot be retried later; it is only recorded.
      await queue.notePreCheckout(q.id, input).catch(() => {});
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
    // Store it BEFORE the first ledger call: Telegram never redelivers a successful_payment, so a crash from here on must not lose it.
    let queued = false;
    try {
      await queue.enqueuePaid(input, PAY_GRACE_SECONDS);   // false = this charge is already queued (a duplicate delivery): still one row, and the ledger call below is idempotent
      queued = true;
    } catch (e) {
      console.error('payment queue unavailable, trying the ledger directly:', e instanceof Error ? e.name : 'unknown');
    }
    for (let i = 0; ; i++) {
      try {
        const paid = await d.ledger.paid(input);
        if (queued) await queue.done(`paid:${input.telegramChargeId}`).catch(() => {});   // if this fails the worker repeats a harmless idempotent call
        const notice = paid.design && card ? cardPaidNotice(l, paid.design) : null;   // ARCHA.61: a premium card design was paid for
        return void (await (notice ? reply(ctx, notice.text, notice.buttons) : reply(ctx, t(l, 'paidThanks'))));
      } catch {
        if (i >= delays.length) break;
        await sleep(delays[i]!);
      }
    }
    // The queue worker keeps trying (capped exponential backoff) and tells the owner if it gives up. Without a queue the log line carries everything for scripts/replay-paid.ts (the ledger is idempotent).
    if (!queued) console.error('ledger paid failed after retries; replay with scripts/replay-paid.ts:', JSON.stringify(input));
    await reply(ctx, t(l, 'payDelayed'));
  });

  bot.on('inline_query', async (ctx) => {
    const q = ctx.inlineQuery;
    const l = langOf(ctx);
    // ARCHA.61: "📤 Yuborish" under a finished card opens this query: the card the person made last, sent as the picture the bot already has
    if (d.card && q.query.trim() === 'card') {
      const draft = await d.card.store.get(q.from.id).catch(() => null);
      if (draft?.fileId) return void (await d.tg.answerInlineQuery(q.id, [{ id: 'card', title: ct(l).inlineTitle, description: ct(l).inlineDesc, text: '', photo: { fileId: draft.fileId, ...(draft.caption ? { caption: draft.caption } : {}) } }], 5));
    }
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
    // a second result for everyone: the days left to the new year and a wish as the "fortune" (a different one on every query)
    const left = newYearLeft(d.now ? d.now() : new Date());
    const wish = nextWish(l, 'friend', Math.floor(Math.random() * 1000)).text;
    results.push({ id: 'countdown', title: t(l, 'inlineCountTitle'), description: t(l, 'inlineCountDesc'),
      text: t(l, 'inlineCountText').replace('{d}', String(left.d)).replace('{h}', String(left.h)).replace('{wish}', wish),
      buttons: [[{ text: t(l, 'btnCreate'), url: botLink, style: 'primary' as const }]] });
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
    reportBotError(err);   // decision 47: the owner's grouped error summary (class and update type only)
  });
  return bot;
}
