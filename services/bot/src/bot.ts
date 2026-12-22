import { Bot, type Context } from 'grammy';
import { z } from 'zod';
import { reportBotError } from './error-report.js';
import { DEFAULT_ZONE, GROUP_GAME_PAYLOAD, countdownParts, countdownText, ct, links, newYearMs, nextWish, safeZone, tn, type FunnelEventName } from '@archajon/shared';
import { LANGS, LANG_FLAGS, LANG_NAMES, pickLang, t, type Key, type Lang } from './i18n.js';
import { SUPPORT_MAX_CHARS, type SupportPort } from './support.js';
import { BlockedError, type SantaApi, type ApiPort, type Button, type InlineResult, type LedgerPort, type PaidInput, type DraftPort, type PayQueuePort, type PointsPort, type StatePort, type TelegramPort, type UserStatus } from './ports.js';
import { registerPoints } from './points.js';
import { memoryState } from './state.js';
import { memoryDrafts } from './drafts.js';
import { createLookPictures } from './look-pictures.js';
import { registerLetters } from './letters.js';
import { memoryPayQueue } from './pay-queue.js';
import { registerAdminCommands } from './admin.js';
import { registerDemo, type StartSample } from './demo.js';
import { registerGiftReply } from './gifts.js';
import { PAGER_NOOP } from './pager.js';
import { helpHowButtons, views, type OpenFn, type View } from './views.js';
import { aliasCommands } from './commands.js';
import type { AdminPort } from './admin-port.js';
import { cardPaidNotice, registerCard } from './card.js';
import type { CardDeps } from './card-ports.js';
import type { BannerStore } from './banner.js';
import type { GroupGame } from './group-game.js';
import { loadTestGuard } from './load-test-guard.js';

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
  /** ARCHA.62: the points screens in the chat (home, spend, buy, send, marathon, rating, rules). Absent: "⭐ Ballarim" opens the Mini App wallet as before. */
  points?: PointsPort;
  /** ARCHA.30 A2: the owner's admin commands and buttons. Absent: the admin tools do not exist in this bot. */
  admin?: { ownerId: number; port: AdminPort };
  /** ARCHA.61: the greeting card made inside the chat. Absent: /karta only opens the Mini App. */
  card?: CardDeps;
  /** Owner decision 81: the group game "Kim yaxshi biladi". Absent: /qorbobo in a group only points to the bot (old behaviour; tests). */
  groupGame?: GroupGame;
  /** Qorbobo (Secret Santa): the group's room for /sovga. Absent: /sovga in a group only points to the bot's private chat. */
  santa?: SantaApi;
  /** Commands one person may send per minute (default COMMANDS_PER_MINUTE = 10). Only tests change it. */
  commandsPerMinute?: number;
  /** Length of the command-limit window in seconds (default 60). Only tests change it: a test that counts commands must not straddle a window edge. */
  commandWindowSeconds?: number;
  /** Clock for the New Year countdown and the players cache. Only tests change it. */
  now?: () => Date;
  /** Pause between the messages of one /demo section (default 150 ms: Telegram's per-chat pace). Only tests change it. */
  demoPauseMs?: number;
}

const TreeId = z.string().uuid();
const START_SIR = /^sir_(-?\d{1,20})$/;
/** Qorbobo: the invite code of a room (10 characters, the group's button and the notice carry it) */
const START_SANTA = /^santa_([A-Za-z0-9]{10})$/;
const START_LINK_LETTER = /^mk_([A-Za-z0-9_-]{16})$/;
const START_GIFT = /^g_([A-Za-z0-9_-]{12})$/;   // decision 92 A: a points gift link, opened by a friend
const START_TREE = /^tree_([0-9a-fA-F-]{36})$/;
const START_GUEST = /^p_([A-Za-z0-9_-]{59})$/;   // idea 31: a browser guest's result token (services/api guest-token)
/** ARCHA.32: commands one person may send per minute; the rest are ignored without an answer. */
export const COMMANDS_PER_MINUTE = 10;
/** idea 51: an /elon ask is valid for a day; the consent record starts at generation 0 with no tree */
export const ELON_ASK_TTL_S = 24 * 3600;
const ELON_NONE = { on: false, tree: null, gen: 0 };
const START_REF = /^ref_(\d{1,20})$/;
/** Marketing source (shared SOURCE_CODE rule, lowercase only): /start src_<code>. ref_<id> counts as the source 'ref' (the id is never stored). */
const START_SRC = /^src_([a-z0-9_]{1,32})$/;
const STATUS_TIMEOUT_MS = 700;
/** ARCHA.57 G4: the news channel (url button). */
export const NEWS_URL = 'https://t.me/archajon_news';
/** ARCHA.57 G2 + decision 59: the players count is shown only from this (1 000 itself counts), and asked of the API at most every PLAYERS_CACHE_MS. */
export const PLAYERS_MIN_SHOWN = 1000;
export const PLAYERS_CACHE_MS = 10 * 60_000;
/** Decision 59: the count rounded DOWN so it is never overstated: to hundreds below 10 000 ("1 200+"), thousands below 100 000 ("15 000+"), ten-thousands above; null below 1 000. */
export function roundedPlayers(n: number): number | null {
  if (!Number.isFinite(n) || n < PLAYERS_MIN_SHOWN) return null;
  const step = n < 10_000 ? 100 : n < 100_000 ? 1_000 : 10_000;
  return Math.floor(n / step) * step;
}
/** Decision 58: the text key of each level name (the Mini App's level words). */
const LEVEL_KEY = { silver: 'uiLevelSilver', gold: 'uiLevelGold', diamond: 'uiLevelDiamond' } as const satisfies Record<string, Key>;
/** Decision 56: a tree has this many questions (the Mini App's QUESTION_COUNT). */
const QUESTIONS_PER_TREE = 10;
/** ARCHA.57 G3 (SUPERSEDED 2026-12-21 by docs/bot/STATUS.md, the four-part countdown): the day count shows from 45 days out up to 30 Dec; the zone without a stored one is Tashkent. */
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
  // replies made through ctx (this Bot's own api) never reach a synthetic person or group either (owner, 2026-12-21)
  bot.api.config.use(loadTestGuard);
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
  /** "Open the Mini App": a web_app button in a private chat, a link to the bot elsewhere. `openIn` is the same rule without a ctx (the admin's /demo shows both). */
  const openIn = (priv: boolean) => (text: string, param?: string): Button => (priv ? { text, webApp: app(param), style: 'primary' } : { text, url: botLink, style: 'primary' });
  const open = (ctx: Context, text: string, param?: string): Button => openIn(isPrivate(ctx))(text, param);
  const reply = (ctx: Context, text: string, buttons?: Button[][]) => d.tg.sendMessage(ctx.chat!.id, text, buttons);
  /** The ctx-bound "open the Mini App" button the shared screens (views.ts) take, and the one-liner that sends such a screen. */
  const openFor = (ctx: Context): OpenFn => (text, param) => open(ctx, text, param);
  const say = (ctx: Context, v: View) => reply(ctx, v.text, v.buttons);

  bot.use(aliasCommands);   // ARCHA.65: /yolka, /tree, /agac ... reach the canonical handlers

  // ---- gates, in this order: bots, the command limit, the stored language, the ban ----
  bot.use(async (ctx, next) => {
    if (ctx.from?.is_bot) return;   // ARCHA.32: another bot is never answered
    const text = ctx.message?.text;
    const isOwner = ctx.from?.id === d.admin?.ownerId;   // the owner is not rate limited or ban-checked in chat: the API decides what the owner may do
    if (ctx.from && text?.startsWith('/') && !isOwner) {
      // fail open: a broken rate-limit table must not silence the bot
      const ok = await state.hit(`cmd:${ctx.from.id}`, d.commandWindowSeconds ?? 60, d.commandsPerMinute ?? COMMANDS_PER_MINUTE).catch(() => true);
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
          return void (await say(ctx, views.banned(langOf(ctx), openFor(ctx))));
        }
      }
    }
    await next();
  });

  if (d.admin) {
    registerAdminCommands(bot, { ownerId: d.admin.ownerId, admin: d.admin.port, send: (chatId, text, buttons) => d.tg.sendMessage(chatId, text, buttons), answer: (id, text) => d.tg.answerCallbackQuery(id, text), langOf,
      footer: (ctx) => open(ctx, t(langOf(ctx), 'btnOpen')),   // decision 55a
      edit: (ctx, text, buttons) => editHere(ctx, text, buttons) });   // decision 55c: the support list's page buttons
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
  const editHere = (ctx: Context, text: string, buttons: Button[][], opts?: { boldFirstLine?: boolean }): Promise<boolean> => {
    const m = ctx.callbackQuery?.message;
    if (!m) return Promise.resolve(false);
    return d.tg.editMessage(m.chat.id, m.message_id, text, buttons, !('text' in m && typeof m.text === 'string'), opts);
  };
  /** Owner 2026-12-20: a new language on the first message swaps the banner too (its text is in that language); false = not editable. */
  const editFirst = async (ctx: Context, l: Lang, v: { text: string; buttons: Button[][]; days: number | null }): Promise<boolean> => {
    const m = ctx.callbackQuery?.message;
    const banner = m && 'animation' in m && m.animation && d.tg.editAnimation ? d.banners?.pick(l, null) ?? null : null;
    if (m && banner) {
      try {
        const r = await d.tg.editAnimation!(m.chat.id, m.message_id, banner.animation, v.text, v.buttons);
        if (r !== false) {
          if (!banner.cached && r) d.banners!.remember(banner.key, r);
          return true;
        }
      } catch (e) {
        if (e instanceof BlockedError) throw e;
        if (banner.cached) d.banners!.forget(banner.key);   // a stale file_id: keep the old banner, only the caption changes
      }
    }
    return editHere(ctx, v.text, v.buttons);
  };
  // ARCHA.63: the wishes box in the chat (status message, lists, writing a letter, opening early)
  const drafts = d.drafts ?? memoryDrafts();
  // decision 53: answering a gift from the chat; registered BEFORE the letters box so its text step is looked at first (it shares the draft with the letters)
  registerGiftReply(bot, { api: d.api.gifts, drafts, tg: d.tg, langOf, isPrivate, reply: (ctx, text, buttons) => reply(ctx, text, buttons), editHere, openFor });
  const lettersUi = registerLetters(bot, {
    looks: createLookPictures(d.tg),
    api: d.api.letters, drafts, tg: d.tg, now: () => (d.now ? d.now() : new Date()), langOf, editHere, open, isPrivate, botLink, baseUrl: d.baseUrl,
    reply: (ctx, text, buttons) => reply(ctx, text, buttons),
    zoneOf: async (ctx) => (statusSeen.get(ctx.update) ?? (ctx.from ? await withTimeout(d.api.userStatus(ctx.from.id), STATUS_TIMEOUT_MS).catch(() => null) : null))?.timezone ?? null,
  });
  // ARCHA.57 G2: the real players count, asked of the API at most every 10 minutes (a failure keeps the last known value)
  let players: { n: number | null; at: number } = { n: null, at: 0 };
  const now = () => (d.now ? d.now() : new Date());
  // ARCHA.61: the card flow (/karta, the menu button, the `start=card` link, its buttons and the name it waits for) is registered before the generic handlers below
  const card = d.card ? registerCard(bot, {
    deps: { ...d.card, rememberVideo: d.card.rememberVideo ?? ((uid, fileId) => (state.setVideo ? state.setVideo(uid, fileId) : Promise.resolve())) }, langOf, botLink, now, rand: Math.random, sleep,
    answer: (id, text) => d.tg.answerCallbackQuery(id, text),
    walletButton: (l) => ({ text: ct(l).btnWallet, webApp: app('wallet') }),
    openButton: (l) => ({ text: t(l, 'btnOpen'), webApp: app() }),   // decision 55a
    editHere: (ctx, text, buttons) => editHere(ctx, text, buttons),   // decision 80: the /start message becomes step 1 in place
    backToStart: async (ctx) => { const v = await startView(ctx, langOf(ctx)); if (!(await editHere(ctx, v.text, v.buttons))) await say(ctx, v); },
    ...(d.support ? { cancelSupport: (id: number) => d.support!.cancel(id) } : {}),
  }) : null;
  async function playersCount(): Promise<number | null> {
    if (now().getTime() - players.at < PLAYERS_CACHE_MS) return players.n;
    players = { n: players.n, at: now().getTime() };   // set first: a slow API is asked once per window, not once per /start
    try { players = { n: await withTimeout(d.api.playersCount(), STATUS_TIMEOUT_MS), at: players.at }; } catch { /* keep the old value */ }
    return players.n;
  }
  /**
   * ARCHA.57 G4+G5 + decision 60: the same menu for everybody; `main` is the state button(s) from ARCHA.56 (the first one green).
   * Rows: main / group (red) / card | letters / points | news / how | language. Without the card feature its slot disappears and letters stand alone in that row.
   */
  const menu = (l: Lang, main: Button[][]): Button[][] => [
    ...main,
    [{ text: t(l, 'btnMenuGroup'), callbackData: 'group', style: 'danger' }],
    [...(d.card ? [{ text: ct(l).menuCard, callbackData: 'c:new:s' }] : []), { text: t(l, 'btnMenuLetters'), callbackData: 'lt:home' }],
    [d.points ? { text: t(l, 'btnMenuPoints'), callbackData: 'pts:home' } : { text: t(l, 'btnMenuPoints'), webApp: app('wallet') }, { text: t(l, 'btnMenuNews'), url: NEWS_URL }],
    [{ text: t(l, 'btnHow'), callbackData: 'how' }, langMenuButton(l)],
  ];
  /**
   * ARCHA.56: what /start says depends on where the person is: a new person gets the pitch; someone who opened the Mini App but has no tree
   * is asked to finish it; a tree nobody answered yet asks to invite friends; a tree with answers shows how many came in.
   * ARCHA.57: the text opens with "Salom, <name>!", may end with the players count (> 1 000) and the days to New Year; the menu is the same for everybody.
   * The API is asked at most twice (700 ms each); if it is slow or down the person simply gets the pitch, never an error.
   */
  async function startView(ctx: Context, l: Lang, sample?: StartSample): Promise<{ text: string; buttons: Button[][]; howMain: Button; hasTree: boolean; days: number | null }> {
    // decision 49: the admin's /demo passes a `sample` (a made-up state of the person) and nothing is asked of the API
    const uid = sample ? undefined : ctx.from?.id;
    let body = t(l, 'startPitch');
    // owner 2026-12-20: the button that starts the game is green (success), alone in the first row
    let main: Button[][] = [[{ ...open(ctx, t(l, 'btnMakeTree')), style: 'success' }]];
    // ARCHA.60: the state button under "how it works"
    let howMain: Button = open(ctx, t(l, 'btnMakeTree'));
    let tree: Awaited<ReturnType<ApiPort['getTreeByOwner']>> = sample?.tree ? { treeId: 'sample', title: null, ...sample.tree } : null;
    let treeKnown = !!uid || !!sample;
    if (uid) {
      try { tree = await withTimeout(d.api.getTreeByOwner(uid), STATUS_TIMEOUT_MS); } catch { treeKnown = false; }
    }
    const invite: Button = { text: t(l, 'btnInvite'), switchInline: 'invite' };   // decision 102 A: the referral link, see the inline query below
    if (treeKnown && tree && tree.guessCount > 0) {
      // decision 58: "N baubles! Best friend: name (score/10). K more friends - and the tree becomes <level>."; the last sentence is dropped at the top level
      const parts = [tn(l, 'startHasFriends', tree.guessCount).replace('{n}', String(tree.guessCount))];
      if (tree.top) {
        const who = greetingName(tree.top.name ?? undefined) ?? t(l, 'startAnonFriend');   // a hidden name stays hidden: "anonymous friend" in the person's language
        parts.push(t(l, 'startBest').replace('{ball}', String(tree.top.score)).replace('{total}', String(tree.top.total ?? 10)).replace('{top}', () => who));
      }
      if (tree.next) parts.push(tn(l, 'startNextLevel', tree.next.left).replace('{n}', String(tree.next.left)).replace('{level}', t(l, LEVEL_KEY[tree.next.level])));
      body = parts.join(' ');
      // idea 43: several trees: the totals under the current tree's numbers
      if ((tree.trees ?? 1) > 1) body += `\n${t(l, 'botAllTrees').replace('{trees}', String(tree.trees)).replace('{friends}', String(tree.friends ?? 0))}`;
      main = [[{ ...open(ctx, t(l, 'btnOpenMyTree')), style: 'success' }], [invite]];
      howMain = { text: t(l, 'btnHowResults'), webApp: app() };
    } else if (treeKnown && tree) {
      body = t(l, 'startTreeReady');   // decision 57
      main = [[{ ...invite, style: 'success' }], [{ text: t(l, 'btnOpenMyTree'), webApp: app() }]];
      howMain = { text: t(l, 'btnHowShare'), switchInline: '' };
    } else if (treeKnown && (uid || sample)) {
      const st = sample ? { exists: sample.exists, draftAnswered: sample.draftAnswered } : statusSeen.get(ctx.update) ?? await withTimeout(d.api.userStatus(uid!), STATUS_TIMEOUT_MS).then((s) => s, () => null);
      // decision 87 (the Mini App home uses the same rule): no saved answer = no draft = the "make my tree" view; 1+ saved answers = "Davom ettirish · N/10"
      const answered = st?.exists && typeof st.draftAnswered === 'number' ? st.draftAnswered : 0;
      if (answered >= 1) {
        // decision 56: "K questions left" while fewer than 10 are answered; all 10 answered: only the name is missing = the generic text
        const left = answered < QUESTIONS_PER_TREE ? QUESTIONS_PER_TREE - answered : null;
        body = left === null ? t(l, 'startContinue') : tn(l, 'startContinueK', left).replace('{n}', String(left));
        const label = t(l, 'btnContinueN').replace('{n}', String(answered));
        main = [[{ ...open(ctx, label), style: 'success' }]]; howMain = open(ctx, label);
      }
    }
    const lines: string[] = [];
    const name = greetingName(ctx.from?.first_name);
    if (name) lines.push(t(l, 'startHello').replace('{name}', name), '');
    lines.push(body);
    const extra: string[] = [];
    const n = sample ? sample.players : await playersCount();
    const shown = n === null ? null : roundedPlayers(n);   // decision 59
    if (shown !== null) extra.push(tn(l, 'startPlayers', shown).replace('{n}', `${String(shown).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0')}+`));
    const days = sample ? sample.days : daysToNewYear(now(), statusSeen.get(ctx.update)?.timezone);
    if (days !== null) {   // the same four parts as the letters: the moment is 1 January 00:00 in the person's zone
      const t0 = now().getTime(), z = safeZone(statusSeen.get(ctx.update)?.timezone);
      extra.push(t(l, 'startCountdown').replace('{cd}', countdownText(l, countdownParts(newYearMs(z, t0), t0))));
    }
    if (extra.length) lines.push('', ...extra);
    return { text: lines.join('\n'), buttons: menu(l, main), howMain, hasTree: !!tree, days };
  }
  /** The first message (private chat): the state-aware text and buttons, as the animation's caption when one is configured. */
  async function sendFirst(ctx: Context, l: Lang) {
    const { text, buttons, hasTree, days } = await startView(ctx, l);
    const chatId = ctx.chat!.id;
    // the menu button left of the composer: "Make a tree" until the person has one, then "My tree", in their language; cosmetic, so a failure is ignored
    void d.tg.setMenuButton(chatId, t(l, hasTree ? 'menuButton' : 'menuButtonNew'), app()).catch(() => {});
    const banner = d.banners?.pick(l, null) ?? null;   // no day number on the picture: the time is in the caption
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

  // decision 49: the owner's /demo (the sections of every reply state); anybody else gets the ordinary "unknown command"
  if (d.admin) {
    registerDemo(bot, {
      ownerId: d.admin.ownerId, langOf, send: (chatId, text, buttons) => d.tg.sendMessage(chatId, text, buttons), answer: (id, text) => d.tg.answerCallbackQuery(id, text),
      baseUrl: d.baseUrl, botLink, app, openIn, startView, langList, now,
      aiWish: !!d.card?.aiWish, portrait: !!d.card?.portrait, ...(d.demoPauseMs !== undefined ? { pauseMs: d.demoPauseMs } : {}),
    });
  }

  /** Decision 81: a group's /qorbobo (and the welcome `/start qorbobo` Telegram sends when the bot is added with ?startgroup=qorbobo) opens the lobby in the language of whoever asked. */
  const openGame = async (ctx: Context) => {
    const from = ctx.from!;
    const lang = (await state.get(from.id).catch(() => ({ lang: null }))).lang ?? pickLang(from.language_code);
    await d.groupGame!.open(ctx.chat!.id, { id: from.id, name: greetingName(from.first_name) ?? from.username ?? String(from.id) }, lang);
  };
  const inGroup = (ctx: Context) => !!d.groupGame && !!ctx.from && (ctx.chat?.type === 'group' || ctx.chat?.type === 'supergroup');

  // decision 89: the Mini App's Help page opens the two support intakes by deep link (the same as /feedback and /paysupport)
  // B6: one open intake per person. Opening one closes the other, and the reply says which one is active now.
  const intakeNow = (l: Lang, to: 'payment' | 'feedback', prev: 'payment' | 'feedback' | null): View => {
    const v = views.intake(l, to === 'feedback' ? 'feedbackAsk' : 'supportAsk');
    if (!prev || prev === to) return v;
    const name = (x: 'payment' | 'feedback') => t(l, x === 'feedback' ? 'topicFeedback' : 'topicSupport');
    return { ...v, text: `${t(l, 'intakeSwitched').replace('{prev}', name(prev)).replace('{now}', name(to))}\n\n${v.text}` };
  };
  const paysupportHandler = async (ctx: Context) => {
    if (!d.support || !isPrivate(ctx) || !ctx.from) return say(ctx, views.info(langOf(ctx), openFor(ctx), 'paysupport'));
    const prev = await d.support.begin(ctx.from.id);
    return say(ctx, intakeNow(langOf(ctx), 'payment', prev));
  };
  const feedbackHandler = async (ctx: Context) => {
    if (!d.support || !isPrivate(ctx) || !ctx.from) return say(ctx, views.info(langOf(ctx), openFor(ctx), 'feedbackOff'));
    const prev = await d.support.begin(ctx.from.id, 'feedback');
    return say(ctx, intakeNow(langOf(ctx), 'feedback', prev));
  };

  // idea 44: a channel admin forwards a channel post to the bot in private: the channel is tied to their tree
  const linkChannel = async (ctx: Context, channelId: number) => {
    const l = langOf(ctx);
    const uid = ctx.from!.id;
    const admins = await d.tg.chatAdminIds(channelId);
    if (!admins || !admins.includes(uid)) return say(ctx, views.info(l, openFor(ctx), 'channelNotAdmin'));
    if (!(await d.tg.botCanPost(channelId))) return say(ctx, views.info(l, openFor(ctx), 'channelNoPost'));
    const r = await withTimeout(d.api.linkChannel(channelId, uid), 5000).catch(() => ({ error: 'FAILED' as const }));
    if ('error' in r) return say(ctx, views.info(l, openFor(ctx), r.error === 'NO_TREE' ? 'channelNeedTree' : r.error === 'CHANNEL_TAKEN' ? 'channelTaken' : 'tempError'));
    // the post names no person: subscribers play the tree from the button
    await d.tg.sendMessage(channelId, t(l, 'channelPost'), [[{ text: t(l, 'channelPlay'), url: `${botLink}?startapp=tree_${r.treeId}`, style: 'primary' }]]);
    return say(ctx, views.info(l, openFor(ctx), 'channelLinked'));
  };
  bot.on('message', async (ctx, next) => {
    const m = ctx.message as { forward_origin?: { type: string; chat?: { id: number } }; forward_from_chat?: { type: string; id: number } };
    const channelId = m.forward_origin?.type === 'channel' ? m.forward_origin.chat?.id : m.forward_from_chat?.type === 'channel' ? m.forward_from_chat.id : undefined;
    if (isPrivate(ctx) && ctx.from && channelId !== undefined) return linkChannel(ctx, channelId);
    return next();
  });
  bot.command('kanal', (ctx) => say(ctx, views.info(langOf(ctx), openFor(ctx), 'channelHowTo')));
  bot.command('start', async (ctx) => {
    const l = langOf(ctx);
    const arg = String(ctx.match ?? '').trim();
    if (isPrivate(ctx) && arg === 'paysupport') return paysupportHandler(ctx);
    if (isPrivate(ctx) && arg === 'feedback') return feedbackHandler(ctx);
    if (isPrivate(ctx) && arg === 'tabrik') return lettersUi.greeting(ctx);   // idea 15: the share sheet's Tabriknoma tile
    if (arg === GROUP_GAME_PAYLOAD) {   // ?startgroup=qorbobo (in the group) and ?start=qorbobo (an old group message's button, in the bot chat)
      if (inGroup(ctx)) return openGame(ctx);
      if (isPrivate(ctx)) return say(ctx, views.qorbobo(l, botLink, true));
    }
    const m = START_TREE.exec(arg);
    const sir = START_SIR.exec(arg);
    const sv = START_SANTA.exec(arg);
    if (sv && isPrivate(ctx)) return say(ctx, views.santaJoin(l, openFor(ctx), sv[1]!));
    const gp = START_GUEST.exec(arg);
    if (gp && isPrivate(ctx)) {
      // the owner's name for the reply; a slow or failed lookup keeps the plain text
      const info = await withTimeout(d.api.getGuestTree?.(gp[1]!) ?? Promise.resolve(null), 700).catch(() => null);
      return say(ctx, views.guestSave(l, openFor(ctx), gp[1]!, info?.ownerName ?? null));
    }
    const uid = ctx.from?.id;
    if (sir && isPrivate(ctx)) {
      if (uid) track(uid, 'start_pressed', { source: 'deep_link' });
      return say(ctx, views.sirOpen(l, openFor(ctx), sir[1]!));
    }
    const mk = START_LINK_LETTER.exec(arg);
    if (mk && isPrivate(ctx)) {   // letters by link: the first person who opens the link takes the letter
      if (uid) track(uid, 'start_pressed', { source: 'deep_link' });
      return lettersUi.claim(ctx, mk[1]!);
    }
    const gift = START_GIFT.exec(arg);
    if (gift && isPrivate(ctx) && pointsUi) {   // decision 92 A: the friend sees what the link is worth and claims it (one per link)
      if (uid) track(uid, 'start_pressed', { source: 'deep_link' });
      return pointsUi.openGift(ctx, gift[1]!);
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
      if (!found) return say(ctx, views.treeMissing(l, openFor(ctx)));
      // the owner's name only when the API gave one (the owner may hide it); never a guess
      const name = 'ownerName' in found && typeof found.ownerName === 'string' && found.ownerName.trim() ? found.ownerName.trim().slice(0, 32) : null;
      return say(ctx, views.treeLink(l, openFor(ctx), name, treeId));
    }
    // No payload, a referral, or a malformed one: the first message (idempotent: pressing /start again sends the same message).
    const src = START_SRC.exec(arg)?.[1] ?? (START_REF.test(arg) ? 'ref' : undefined);
    // the first start of a person keeps its source (the API ignores later ones); analytics must never hold up the reply
    const inviter = START_REF.exec(arg)?.[1];
    if (uid && src && isPrivate(ctx)) void d.api.recordSource(uid, src, inviter ? Number(inviter) : undefined).catch(() => {});
    if (uid) track(uid, 'start_pressed', { source: START_REF.test(arg) ? 'referral' : 'plain', ...(src ? { src } : {}) });
    if (!isPrivate(ctx)) return say(ctx, views.groupPitch(l, openFor(ctx)));
    return sendFirst(ctx, l);
  });

  // /sir in a group: the bot confirms with Telegram's own update that this person is here, then points them to the Mini App.
  // idea 13: /raqam <6 digits> finds a tree whose owner switched its number on (private chat; the Mini App search is the same search)
  bot.command('raqam', async (ctx) => {
    const l = langOf(ctx);
    if (!isPrivate(ctx) || !ctx.from) return say(ctx, views.findAsk(l, openFor(ctx)));
    const n = String(ctx.match ?? '').trim();
    if (!/^\d{6}$/.test(n)) return say(ctx, views.findAsk(l, openFor(ctx)));
    const r = d.api.findTreeByNumber ? await withTimeout(d.api.findTreeByNumber(ctx.from.id, n), 7000).catch(() => null) : null;
    if (r?.result === 'found') return say(ctx, views.findFound(l, openFor(ctx), r.tree.title, r.tree.guessCount, r.tree.treeId));
    return say(ctx, views.findResult(l, openFor(ctx), r?.result === 'limited' ? 'botFindLimited' : 'botFindNotFound'));
  });
  bot.command('sir', async (ctx) => {
    const l = langOf(ctx);
    if (isPrivate(ctx) || !ctx.from || !ctx.chat) return say(ctx, views.sirPrivate(l, openFor(ctx)));
    try {
      await withTimeout(d.api.confirmMember(ctx.chat.id, ctx.from.id, 'title' in ctx.chat ? ctx.chat.title : undefined, true), 3000);
    } catch {
      return say(ctx, views.info(l, openFor(ctx), 'tempError'));
    }
    return say(ctx, views.sirGroup(l, botLink, ctx.chat.id));
  });
  // idea 51: the owner announces the finished archa in THIS group. Consent is per group (bot.user_state data.elon),
  // given by the owner's yes and revoked by /elon off. An announcement goes out only where consent is on, once per tree.
  const announceTo = async (ownerId: number, chatId: number, tree: { treeId: string; ownerName?: string | null | undefined }, lang: Lang, open: OpenFn): Promise<boolean> => {
    const g = await state.elonGet?.(ownerId, chatId) ?? { on: false, tree: null };
    if (!g.on || g.tree === tree.treeId) return false;
    const v = views.elonPost(lang, open, tree.ownerName);
    await d.tg.sendMessage(chatId, v.text, v.buttons);
    await state.elonSet?.(ownerId, chatId, { tree: tree.treeId });
    return true;
  };
  bot.command('elon', async (ctx) => {
    const l = langOf(ctx);
    if (isPrivate(ctx) || !ctx.from || !ctx.chat) return say(ctx, views.info(l, openFor(ctx), 'elonGroupOnly'));
    const uid = ctx.from.id;
    const chatId = ctx.chat.id;
    if (String(ctx.match ?? '').trim().toLowerCase() === 'off') {
      // revoking bumps the generation: every ask made before this moment is refused
      const cur = await state.elonGet?.(uid, chatId) ?? ELON_NONE;
      await state.elonSet?.(uid, chatId, { on: false, gen: cur.gen + 1 });
      return say(ctx, views.info(l, openFor(ctx), 'botElonOff'));
    }
    const tree = await withTimeout(d.api.getTreeByOwner(uid), 3000).catch(() => null);
    if (!tree) return say(ctx, views.info(l, openFor(ctx), 'elonNoTree'));
    const g = await state.elonGet?.(uid, chatId) ?? ELON_NONE;
    if (!g.on) return say(ctx, views.elonAsk(l, tree.treeId, g.gen, Math.floor(Date.now() / 1000)));
    if (g.tree === tree.treeId) return say(ctx, views.info(l, openFor(ctx), 'elonAlready'));
    await announceTo(uid, chatId, tree, (await state.get(uid)).lang ?? l, openFor(ctx));
  });
  bot.callbackQuery(/^elon:[yn]:[0-9a-f-]{36}:\d{1,6}:[0-9a-z]{1,8}$/, async (ctx) => {
    const cb = ctx.callbackQuery;
    const m = /^elon:([yn]):([0-9a-f-]{36}):(\d{1,6}):([0-9a-z]{1,8})$/.exec(cb.data)!;
    const l = langOf(ctx);
    const treeId = m[2]!;
    const gen = Number(m[3]);
    const askedAt = parseInt(m[4]!, 36);
    const chatId = cb.message?.chat.id;
    if (chatId === undefined) return void (await d.tg.answerCallbackQuery(cb.id));
    // only the tree's owner can answer: the presser must own this very tree
    const tree = await withTimeout(d.api.getTreeByOwner(cb.from.id), 3000).catch(() => null);
    if (!tree || tree.treeId !== treeId) return void (await d.tg.answerCallbackQuery(cb.id, t(l, 'elonOwnerOnly')));
    const g = await state.elonGet?.(cb.from.id, chatId) ?? ELON_NONE;
    const now = Math.floor(Date.now() / 1000);
    // stale: made before the latest /elon off, older than 24 h, or stamped in the future
    if (gen !== g.gen || now - askedAt > ELON_ASK_TTL_S || askedAt > now + 60) return void (await d.tg.answerCallbackQuery(cb.id, t(l, 'botElonExpired')));
    if (m[1] === 'n') return void (await d.tg.answerCallbackQuery(cb.id, t(l, 'elonCancelled')));
    await state.elonSet?.(cb.from.id, chatId, { on: true });
    const posted = await announceTo(cb.from.id, chatId, tree, (await state.get(cb.from.id)).lang ?? l, openFor(ctx));
    await d.tg.answerCallbackQuery(cb.id, posted ? undefined : t(l, 'elonAlready'));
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
      return say(ctx, views.info(l, openFor(ctx), 'tempError'));
    }
    return say(ctx, views.archa(l, openFor(ctx), !!tree));
  });

  const simple = (cmd: 'top' | 'karta' | 'video') => bot.command(cmd, (ctx) => say(ctx, views.simple(langOf(ctx), openFor(ctx), cmd)));
  simple('top');
  simple('karta');
  simple('video');
  // ARCHA.63: in a private chat /maktub is the box itself; in a group it points to the Mini App as before
  bot.command('maktub', (ctx) => (isPrivate(ctx) ? lettersUi.open(ctx, false) : say(ctx, views.simple(langOf(ctx), openFor(ctx), 'maktub'))));

  // Decision 81: in a group /qorbobo opens the game "Kim yaxshi biladi" (group-game.ts); in the bot chat it explains how to start it in a group.
  bot.command('qorbobo', (ctx) => (inGroup(ctx) ? openGame(ctx) : say(ctx, views.qorbobo(langOf(ctx), botLink, isPrivate(ctx)))));
  // Qorbobo (Secret Santa): in a group the room of that group (one open room; the button sends people to the Mini App to join); in private the explanation
  bot.command('sovga', async (ctx) => {
    const l = langOf(ctx);
    if (!isPrivate(ctx) && ctx.chat && ctx.from && d.santa) {
      const room = await d.santa.openGroupRoom(ctx.chat.id, ctx.from.id).catch(() => null);
      if (!room) return say(ctx, views.info(l, openFor(ctx), 'tempError'));
      return say(ctx, views.santaGroup(l, botLink, room.inviteCode));
    }
    return say(ctx, views.santaPrivate(l, openFor(ctx)));
  });

  bot.command('lang', (ctx) => reply(ctx, t(langOf(ctx), 'lang'), langList(langOf(ctx), false)));
  // ARCHA.60: the commands in groups; in a private chat the first button opens "how it works" in place
  const helpButtons = helpHowButtons;
  bot.command('help', (ctx) => say(ctx, views.help(langOf(ctx), openFor(ctx), isPrivate(ctx))));
  bot.command('paysupport', paysupportHandler);
  // W4: free-form feedback, stored and answered like a support message (topic `other`; the owner reads it with /support and answers with /reply)
  bot.command('feedback', feedbackHandler);
  bot.command('cancel', async (ctx) => {
    if (d.support && isPrivate(ctx) && ctx.from && await d.support.cancel(ctx.from.id)) return say(ctx, views.info(langOf(ctx), openFor(ctx), 'supportCancelled'));
    if (isPrivate(ctx) && ctx.from && await drafts.clear(ctx.from.id)) return say(ctx, views.info(langOf(ctx), openFor(ctx), 'ltCancelled'));
    return say(ctx, views.info(langOf(ctx), openFor(ctx), 'unknown'));
  });
  // ARCHA.32: the policy, and where the person exports or deletes their data (in the Mini App, which has the real login)
  bot.command('privacy', (ctx) => say(ctx, views.privacy(langOf(ctx), d.baseUrl, app, isPrivate(ctx))));

  // ARCHA.32: /stop switches every value notification off at once; one button turns them back on
  bot.command('stop', async (ctx) => {
    if (!ctx.from) return;
    const l = langOf(ctx);
    const changed = await state.setNotifyOff(ctx.from.id, true);
    // best effort: the account (if there is one) learns it too, so no notification is even queued
    void d.api.setNotifications(ctx.from.id, false).catch(() => {});
    if (changed) track(ctx.from.id, 'notifications_opt_out');
    return say(ctx, views.stop(l));
  });

  // ARCHA.62: the points screens come BEFORE the generic callback handler (it ends the chain)
  const pointsUi = d.points ? registerPoints(bot, { points: d.points, tg: d.tg, langOf, editHere, reply: (ctx, text, buttons) => reply(ctx, text, buttons), app, botLink, hasTree: async (uid) => Boolean(await withTimeout(d.api.getTreeByOwner(uid), 2000)) }) : undefined;

  // decision 81: the game's buttons (lobby, the four options of a round); the engine answers every press itself
  if (d.groupGame) {
    const game = d.groupGame;
    bot.callbackQuery(/^gg:/, async (ctx) => {
      const cb = ctx.callbackQuery;
      const chatId = cb.message?.chat.id;
      const from = { id: cb.from.id, name: greetingName(cb.from.first_name) ?? cb.from.username ?? String(cb.from.id) };
      if (chatId === undefined || !(await game.press({ id: cb.id, data: cb.data, chatId, from }))) await d.tg.answerCallbackQuery(cb.id);
    });
  }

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
            if (!(await editFirst(ctx, l, v))) {
              // too old to edit: the first message again, and the old one keeps no language list
              await sendFirst(ctx, l);
              await d.tg.editButtons(cb.message.chat.id, cb.message.message_id, []).catch(() => {});
            }
          } else {
            // /lang: the menu message becomes the confirmation
            const v = views.info(l, openFor(ctx), 'langSet');   // decision 55a: even the confirmation has a button
            await editHere(ctx, v.text, v.buttons);
          }
        }
      } else if (cb.data === 'lang:close' && cb.message) {
        await d.tg.deleteMessage(cb.message.chat.id, cb.message.message_id);
      } else if (cb.data === 'lang:menu' && cb.message) {
        // ARCHA.58: the text asks for a language (the animation stays); "Orqaga" brings the first message back
        const lg = langOf(ctx);
        if (!(await editHere(ctx, t(lg, 'lang'), langList(lg, true), { boldFirstLine: true }))) await d.tg.editButtons(cb.message.chat.id, cb.message.message_id, langList(lg, true));
      } else if ((cb.data === 'lang:back' || cb.data === 'how:back' || cb.data === 'pts:back') && cb.message) {
        const v = await startView(ctx, langOf(ctx));
        if (!(await editHere(ctx, v.text, v.buttons))) await d.tg.editButtons(cb.message.chat.id, cb.message.message_id, v.buttons);
      } else if (cb.data === 'group' && cb.message) {
        // ARCHA.57 G5: the same answer as /qorbobo in a private chat
        await say(ctx, views.qorbobo(langOf(ctx), botLink, true));
      } else if ((cb.data === 'how' || cb.data === 'how:help') && cb.message) {
        // ARCHA.60: the 5 steps replace the message in place (a repeated press changes nothing); the state button and "Orqaga" under it
        const lg = langOf(ctx);
        const v = await startView(ctx, lg);
        const hv = views.how(lg, v.howMain, cb.data === 'how' ? 'how:back' : 'how:helpback');
        if (!(await editHere(ctx, hv.text, hv.buttons))) await say(ctx, hv);
      } else if (cb.data === 'how:helpback' && cb.message) {
        const lg = langOf(ctx);
        if (!(await editHere(ctx, t(lg, 'help'), helpButtons(lg)))) await reply(ctx, t(lg, 'help'), helpButtons(lg));
      } else if (cb.data === 'sup:x' && d.support) {
        // decision 55a: the support / feedback question has a button that leaves it
        await d.support.cancel(cb.from.id).catch(() => false);
        const v = views.info(langOf(ctx), openFor(ctx), 'supportCancelled');
        if (!cb.message || !(await editHere(ctx, v.text, v.buttons))) await say(ctx, v);
      } else if (cb.data === 'gm:digest' || cb.data === 'gm:each') {
        // idea 47: the button under a friend-answer push; the account keeps the choice (the Mini App's Sozlamalar shows the same)
        const mode = cb.data === 'gm:digest' ? 'digest' : 'each';
        const ok = await d.api.setFriendMode(cb.from.id, mode).catch(() => false);
        text = ok ? t(langOf(ctx), mode === 'digest' ? 'botDigestDone' : 'botEachDone') : t(langOf(ctx), 'uiErrorTitle');
      } else if (cb.data === 'notif:on') {
        await state.setNotifyOff(cb.from.id, false);
        void d.api.setNotifications(cb.from.id, true).catch(() => {});
        text = t(langOf(ctx), 'resumeDone');
      } else if (cb.data === PAGER_NOOP) {
        // decision 55c: the "2/5" button of a list only answers
      } else if (cb.message && isPrivate(ctx)) {
        // decision 55b: nobody serves this press (an old build's button, a step that is gone): the message becomes one short line and "Ochish"
        const v = views.stale(langOf(ctx), openFor(ctx));
        await editHere(ctx, v.text, v.buttons);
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
        return void (await (notice ? reply(ctx, notice.text, notice.buttons) : say(ctx, views.paid(l, openFor(ctx), 'paidThanks'))));
      } catch {
        if (i >= delays.length) break;
        await sleep(delays[i]!);
      }
    }
    // The queue worker keeps trying (capped exponential backoff) and tells the owner if it gives up. Without a queue the log line carries everything for scripts/replay-paid.ts (the ledger is idempotent).
    if (!queued) console.error('ledger paid failed after retries; replay with scripts/replay-paid.ts:', JSON.stringify(input));
    await say(ctx, views.paid(l, openFor(ctx), 'payDelayed'));
  });

  bot.on('inline_query', async (ctx) => {
    const q = ctx.inlineQuery;
    const l = langOf(ctx);
    // ARCHA.61: "📤 Yuborish" under a finished card opens this query: the card the person made last, sent as the picture the bot already has
    if (d.card && q.query.trim() === 'card') {
      const draft = await d.card.store.get(q.from.id).catch(() => null);
      if (draft?.fileId) return void (await d.tg.answerInlineQuery(q.id, [{ id: 'card', title: ct(l).inlineTitle, description: ct(l).inlineDesc, text: '', photo: { fileId: draft.fileId, ...(draft.caption ? { caption: draft.caption } : {}) } }], 5));
    }
    // idea 2+3 sharing: the owner's latest result picture, shown as the result before it is sent to a friend (what the friend gets: the picture, the text, the button)
    if (q.query.trim() === 'result') {
      const fileId = await state.pictureOf?.(q.from.id).catch(() => null);
      if (fileId) return void (await d.tg.answerInlineQuery(q.id, [{ id: 'result', title: t(l, 'inlineResultTitle'), text: '', photo: { fileId, caption: `${t(l, 'inlineResultText')}\n${botLink}` }, buttons: [[{ text: t(l, 'btnCreate'), url: botLink, style: 'primary' as const }]] }], 5));
    }
    if (q.query.trim() === 'invite') {
      const url = `${botLink}?start=ref_${q.from.id}`;
      return void (await d.tg.answerInlineQuery(q.id, [{ id: 'invite', title: t(l, 'inlineInviteTitle'), description: t(l, 'inlineInviteHow'), text: `${t(l, 'inlineInviteText')}\n${url}`,
        buttons: [[{ text: t(l, 'btnCreate'), url: botLink, style: 'primary' as const }]] }], 5));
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
    const l = langOf(ctx);
    if (text.startsWith('/')) return say(ctx, views.info(l, openFor(ctx), 'unknown'));
    if (d.support && await d.support.pending(ctx.from.id)) {
      if (text.length > SUPPORT_MAX_CHARS) return reply(ctx, t(l, 'tempError'), views.intake(l, 'supportAsk').buttons);   // still waiting for the message: the cancel button stays
      const ticket = await d.support.submit(ctx.from.id, text);
      return say(ctx, views.info(l, openFor(ctx), ticket === null ? 'supportLimit' : 'supportSaved'));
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
