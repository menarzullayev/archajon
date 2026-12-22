import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { beforeEach, inject } from 'vitest';
import { createApp } from '../src/app.js';
import { createBot } from '../src/bot.js';
import type { Lang } from '../src/i18n.js';
import { memoryState, pgState } from '../src/state.js';
import type { StatePort } from '../src/ports.js';
import { pgDrafts } from '../src/drafts.js';
import { signedHeaders } from '../src/hmac.js';
import type { SupportPort } from '../src/support.js';
import {
  BlockedError, GiftError, LettersError, type ApiPort, type Button, type GiftsApi, type InboxLetter, type InlineResult, type LetterTarget, type LettersApi, type LettersStatus, type LinkReceived, type LinkSent, type SentLetter, type LedgerPort, type PaidInput, type PayQueuePort, type PreCheckoutInput,
  type PreCheckoutResult, type TelegramPort, type TreeSummary, type UserStatus,
  PointsError, type ChatSpendItem, type MarathonKind, type PointsHome, type PointsPort, type RatingPage,
} from '../src/ports.js';

export const BASE = 'https://example.test';
export const HMAC_KEY = 'k'.repeat(40);
export const WEBHOOK_SECRET = 'whsecret-0123456789';
export const PATH_SECRET = 'pathsecret-0123456789';
export const USERNAME = 'archajon_test_bot';

export interface Sent { chatId: number; text: string; buttons?: Button[][] | undefined; silent?: true }

export class FakeTelegram implements TelegramPort {
  sent: Sent[] = [];
  callbacks: { id: string; text?: string | undefined }[] = [];
  preCheckout: { id: string; ok: boolean; error?: string | undefined }[] = [];
  inline: { id: string; results: InlineResult[]; cacheTime: number }[] = [];
  blocked = new Set<number>();
  async sendMessage(chatId: number, text: string, buttons?: Button[][], opts?: { silent?: boolean }) {
    if (this.blocked.has(chatId)) throw new BlockedError();
    this.sent.push({ chatId, text, buttons, ...(opts?.silent ? { silent: true } : {}) });
  }
  animations: { chatId: number; animation: string; caption: string; buttons?: Button[][] | undefined }[] = [];
  failAnimation: Error | null = null;
  /** the photos the bot sent: the picture (a file: path or a file_id), its caption, and the file_id the fake gives it */
  photos: { chatId: number; photo: string; caption: string }[] = [];
  async sendPhoto(chatId: number, photo: string, caption: string, _buttons?: Button[][]) {
    this.photos.push({ chatId, photo, caption });
    return photo.startsWith('file:') ? `FID-${photo.split('/').pop()}` : photo;
  }
  /** the albums the bot sent: each photo with its caption, in order */
  albums: { chatId: number; photo: string; caption: string }[][] = [];
  async sendAlbum(chatId: number, photos: { photo: string; caption: string }[]) {
    this.albums.push(photos.map((p) => ({ chatId, ...p })));
    return photos.map((p) => (p.photo.startsWith('file:') ? `FID-${p.photo.split('/').pop()}` : p.photo));
  }
  async sendAnimation(chatId: number, animation: string, caption: string, buttons?: Button[][]) {
    if (this.blocked.has(chatId)) throw new BlockedError();
    if (this.failAnimation) throw this.failAnimation;
    this.animations.push({ chatId, animation, caption, buttons });
    return animation.startsWith('file:') ? `uploaded-${this.animations.length}` : animation;   // Telegram's file_id of the sent animation
  }
  pickers: { chatId: number; text: string; buttonText: string; requestId: number }[] = [];
  async sendUserPicker(chatId: number, text: string, buttonText: string, requestId: number) { this.pickers.push({ chatId, text, buttonText, requestId }); }
  async answerCallbackQuery(id: string, text?: string) { this.callbacks.push({ id, text }); }
  /** idea 44: the channel admins and whether the bot may post (tests set them) */
  channelAdmins: number[] = [];
  botMayPost = true;
  async chatAdminIds(_chatId: number) { return this.channelAdmins; }
  async botCanPost(_chatId: number) { return this.botMayPost; }
  edits: { chatId: number; messageId: number; buttons: Button[][] }[] = [];
  async editButtons(chatId: number, messageId: number, buttons: Button[][]) { this.edits.push({ chatId, messageId, buttons }); const m = this.shown.get(`${chatId}:${messageId}`); if (m) m.buttons = buttons; }
  textEdits: { chatId: number; messageId: number; text: string; buttons: Button[][]; media: boolean; bold?: true }[] = [];
  /** false = every edit is refused (a message that is too old) */
  editable = true;
  async editMessage(chatId: number, messageId: number, text: string, buttons: Button[][], media: boolean, opts?: { boldFirstLine?: boolean }) { if (!this.editable) return false; this.textEdits.push({ chatId, messageId, text, buttons, media, ...(opts?.boldFirstLine ? { bold: true } : {}) }); if (this.shown.has(`${chatId}:${messageId}`)) this.shown.set(`${chatId}:${messageId}`, { text, buttons }); return true; }
  mediaEdits: { chatId: number; messageId: number; animation: string; caption: string; buttons: Button[][] }[] = [];
  async editAnimation(chatId: number, messageId: number, animation: string, caption: string, buttons: Button[][]) {
    if (!this.editable) return false as const;
    this.mediaEdits.push({ chatId, messageId, animation, caption, buttons });
    return animation.startsWith('file:') ? `edited-${this.mediaEdits.length}` : animation;
  }
  deleted: { chatId: number; messageId: number }[] = [];
  async deleteMessage(chatId: number, messageId: number) { this.deleted.push({ chatId, messageId }); }
  menus: { chatId: number; text: string; url: string }[] = [];
  failMenu = false;
  async setMenuButton(chatId: number, text: string, url: string) { if (this.failMenu) throw new Error('menu refused'); this.menus.push({ chatId, text, url }); }
  async answerPreCheckoutQuery(id: string, ok: boolean, error?: string) { this.preCheckout.push({ id, ok, error }); }
  async answerInlineQuery(id: string, results: InlineResult[], cacheTime: number) { this.inline.push({ id, results, cacheTime }); }
  /** decision 81: the group game edits the messages it sent; `shown` is what each message (chatId:messageId) says now */
  nextMessageId = 1000;
  shown = new Map<string, { text: string; buttons: Button[][] }>();
  admins = new Set<number>();
  async sendMessageWithId(chatId: number, text: string, buttons?: Button[][]) { await this.sendMessage(chatId, text, buttons); const id = ++this.nextMessageId; this.shown.set(`${chatId}:${id}`, { text, buttons: buttons ?? [] }); return id; }
  async isChatAdmin(_chatId: number, userId: number) { return this.admins.has(userId); }
}

export class FakeLedger implements LedgerPort {
  preCheckoutResult: PreCheckoutResult = { ok: true };
  failPre = false;
  failPaid = 0; // number of upcoming paid() calls that throw
  paidCalls: PaidInput[] = [];
  preCalls: PreCheckoutInput[] = [];
  private seen = new Set<string>();
  async preCheckout(i: PreCheckoutInput) {
    this.preCalls.push(i);
    if (this.failPre) throw new Error('ledger down');
    return this.preCheckoutResult;
  }
  async paid(i: PaidInput) {
    this.paidCalls.push(i);
    if (this.failPaid > 0) { this.failPaid--; throw new Error('ledger down'); }
    const duplicate = this.seen.has(i.telegramChargeId);
    this.seen.add(i.telegramChargeId);
    return { duplicate };
  }
}

export class FakeApi implements ApiPort {
  /** idea 44: the answer of linkChannel (tests set it) */
  linkAnswer: { treeId: string } | { error: 'NO_TREE' | 'CHANNEL_TAKEN' | 'FAILED' } = { treeId: '00000000-0000-4000-8000-0000000000aa' };
  linked: Array<{ channelId: number; ownerId: number }> = [];
  async linkChannel(channelId: number, ownerId: number) { this.linked.push({ channelId, ownerId }); return this.linkAnswer; }
  trees = new Map<number, TreeSummary>();
  byId = new Map<string, TreeSummary & { ownerId: number }>();
  fail = false;
  treeDelayMs = 0;
  maintenanceOn = false;
  async maintenance() { if (this.fail) throw new Error('api down'); return this.maintenanceOn; }
  async getTreeByOwner(userId: number) {
    if (this.treeDelayMs) await new Promise((r) => setTimeout(r, this.treeDelayMs));
    if (this.fail) throw new Error('api down');
    return this.trees.get(userId) ?? null;
  }
  async getTree(id: string) { if (this.fail) throw new Error('api down'); return this.byId.get(id) ?? null; }
  members: { chatId: number; userId: number; title: string | undefined; present: boolean }[] = [];
  async confirmMember(chatId: number, userId: number, title: string | undefined, present: boolean) { if (this.fail) throw new Error('api down'); this.members.push({ chatId, userId, title, present }); }
  status = new Map<number, UserStatus>();
  statusFail = false;
  statusDelayMs = 0;
  statusCalls = 0;
  async userStatus(userId: number): Promise<UserStatus> {
    this.statusCalls++;
    if (this.statusDelayMs) await new Promise((r) => setTimeout(r, this.statusDelayMs));
    if (this.statusFail) throw new Error('api down');
    return this.status.get(userId) ?? { exists: false, banned: false, language: null, notificationsOn: true };
  }
  languages: { userId: number; lang: string }[] = [];
  switches: { userId: number; on: boolean }[] = [];
  events: { userId: number; name: string; props: Record<string, unknown> }[] = [];
  async setLanguage(userId: number, lang: string) { this.languages.push({ userId, lang }); return this.status.has(userId); }
  async setNotifications(userId: number, on: boolean) { this.switches.push({ userId, on }); return this.status.has(userId); }
  friendModes: { userId: number; mode: string }[] = [];
  async setFriendMode(userId: number, mode: 'each' | 'digest' | 'off') { this.friendModes.push({ userId, mode }); return true; }
  sources: { userId: number; src: string; referrerId?: number }[] = [];
  failSource = false;
  async recordSource(userId: number, src: string, referrerId?: number) { if (this.failSource) throw new Error('api down'); this.sources.push({ userId, src, ...(referrerId !== undefined ? { referrerId } : {}) }); return true; }
  playersN = 0;
  playersCalls = 0;
  playersFail = false;
  async playersCount() { this.playersCalls++; if (this.playersFail) throw new Error('api down'); return this.playersN; }
  async track(userId: number, name: string, props: Record<string, unknown>) { this.events.push({ userId, name, props }); }
  /** ARCHA.63: scriptable answers of the letters door; `lettersError` makes the next call refuse with that API word. */
  lettersStatus: LettersStatus = { hasTree: true, state: 'none', total: 0, opened: 0, closed: 0, treeId: 'tree-own', opensAt: '2027-01-01T00:00:00+05:00', selfOpensAt: '2028-01-01T00:00:00+05:00', latestHint: null,
    limits: { dailyLimit: 20, usedToday: 0, remaining: 20, perTree: 3, resetsAt: '2026-06-02T00:00:00+05:00', pro: false } };
  lettersInbox: InboxLetter[] = [];
  lettersSent: SentLetter[] = [];
  lettersTargets: LetterTarget[] = [];
  lettersError: { code: string; status?: number } | null = null;
  lettersCalls: { op: string; userId: number; args: unknown[] }[] = [];
  /** the greeting_look switch as the API answers it (off until PR 2 turns it on) */
  greetingLookOnFlag = false;
  invoiceFail = false;
  private lc<T>(op: string, userId: number, args: unknown[], v: T): T {
    this.lettersCalls.push({ op, userId, args });
    if (this.lettersError) { const e = this.lettersError; this.lettersError = null; throw new LettersError(e.status ?? 409, e.code); }
    if (this.fail) throw new Error('api down');
    return v;
  }
  letters: LettersApi = {
    status: async (u) => this.lc('status', u, [], this.lettersStatus),
    inbox: async (u) => this.lc('inbox', u, [], this.lettersInbox),
    sent: async (u) => this.lc('sent', u, [], this.lettersSent),
    targets: async (u) => this.lc('targets', u, [], { targets: this.lettersTargets, ownTreeId: 'tree-own' }),
    write: async (u, treeId, body, self) => this.lc('write', u, [treeId, body, self], { id: 1, opensAt: self ? '2028-01-01T00:00:00+05:00' : '2027-01-01T00:00:00+05:00', self, remaining: 19 }),
    unlock: async (u, id) => this.lc('unlock', u, [id], { opened: true as const, charged: 3 }),
    unlockAll: async (u) => this.lc('unlockAll', u, [], { opened: 2, charged: 10 }),
    invoice: async (u, id) => { if (this.invoiceFail) throw new Error('no invoice'); return this.lc('invoice', u, [id], { link: id === null ? 'https://t.me/$all' : `https://t.me/$one${id}`, stars: id === null ? 39 : 15 }); },
    block: async (u, id, on) => this.lc('block', u, [id, on], undefined),
    remove: async (u, id) => this.lc('remove', u, [id], undefined),
    linkCreate: async (u, body, anonymous, profile, greeting) => this.lc('linkCreate', u, [body, anonymous, profile, greeting], { id: 5, code: 'AbCdEfGhIjKlMnOp', expiresAt: '2027-01-17T00:00:00+05:00', remaining: 19 }),
    linkClaim: async (u, code, profile) => this.lc('linkClaim', u, [code, profile], { status: 'claimed' as const, id: 9, anonymous: false, opensAt: '2027-01-01T00:00:00+05:00' }),
    greetingReminder: async (u, id) => this.lc('greetingReminder', u, [id], { ok: true }),
    greetingLookOn: async (u) => this.lc('greetingLookOn', u, [], this.greetingLookOnFlag),
    linkList: async (u) => this.lc('linkList', u, [], { received: this.linkReceived, sent: this.linkSent }),
    linkUnlock: async (u, id) => this.lc('linkUnlock', u, [id], { opened: true as const, charged: 3 }),
    linkBlock: async (u, id, on) => this.lc('linkBlock', u, [id, on], undefined),
    linkInvoice: async (u, id) => { if (this.invoiceFail) throw new Error('no invoice'); return this.lc('linkInvoice', u, [id], { link: `https://t.me/$link${id}`, stars: 15 }); },
    linkReport: async (u, id) => this.lc('linkReport', u, [id], undefined),
    linkDelete: async (u, id) => this.lc('linkDelete', u, [id], undefined),
    gate: async (u, profile) => this.lc('gate', u, [profile], this.gateState),
    consent: async (u, profile) => { this.lc('consent', u, [profile], undefined); this.gateState = { ...this.gateState, consented: true }; },
    age: async (u, band, profile) => { const r = this.lc('age', u, [band, profile], band === 'under13' ? ('blocked' as const) : ('ok' as const)); if (r === 'ok') this.gateState = { ...this.gateState, band, ageOk: true }; return r; },
  };
  /** decision 53: every reply the chat sent to the gifts door; `giftError` makes the next one refuse with that API word */
  giftReplies: { userId: number; giftId: string; text: string }[] = [];
  giftError: { code: string; status?: number } | null = null;
  gifts: GiftsApi = {
    reply: async (userId, giftId, text) => {
      if (this.fail) throw new Error('api down');
      if (this.giftError) { const e = this.giftError; this.giftError = null; throw new GiftError(e.status ?? 409, e.code); }
      this.giftReplies.push({ userId, giftId, text });
    },
  };
  gateState: { consented: boolean; band: string | null; ageOk: boolean } = { consented: true, band: '18plus', ageOk: true };
  linkReceived: LinkReceived[] = [];
  linkSent: LinkSent[] = [];
}

/** ARCHA.62: the points doors of the API, faked: records every call; `fail` = the API is down, `refuse` = it answers with that error code on the next call. */
export class FakePoints implements PointsPort {
  homeAnswer: PointsHome = { balance: 12, referral: { count: 3, points: 3 }, pro: { active: false, until: null } };
  calls: { method: string; args: unknown[] }[] = [];
  fail = false;
  refuse: string | null = null;
  spendAnswer = { charged: 60, balance: 40, duplicate: false, proUntil: '2031-02-01T00:00:00.000Z' as string | null };
  ratings: Record<MarathonKind, RatingPage> = {
    guesses: { day: '2026-12-16', kind: 'guesses', page: 1, pages: 1, total: 2, rows: [{ rank: 1, name: 'Ali', score: 7, mine: false }, { rank: 2, name: 'Vali', score: 3, mine: true }], me: { rank: 2, score: 3 } },
    invites: { day: '2026-12-16', kind: 'invites', page: 1, pages: 1, total: 0, rows: [], me: null },
  };
  private go<T>(method: string, args: unknown[], value: T): T {
    this.calls.push({ method, args });
    if (this.fail) throw new Error('api down');
    if (this.refuse) { const code = this.refuse; this.refuse = null; throw new PointsError(code); }
    return value;
  }
  async home(userId: number) { return this.go('home', [userId], this.homeAnswer); }
  async spend(userId: number, item: ChatSpendItem, key: string) { return this.go('spend', [userId, item, key], this.spendAnswer); }
  async invoice(userId: number, packId: string) { return this.go('invoice', [userId, packId], { link: `https://t.me/$inv-${packId}`, stars: 82, points: 25 }); }
  /** the ledger's key rule: a key already applied holds nothing again (decision 92 A: a double tap of "Ha, yarat" is one link) */
  applied = new Set<string>();
  async gift(userId: number, amount: number, key: string) {
    const r = this.go('gift', [userId, amount, key], { code: 'AbCdEf123456', expiresAt: '2027-01-08T00:00:00.000Z', balance: 7, duplicate: this.applied.has(key) });
    this.applied.add(key);
    return r;
  }
  async claimGift(userId: number, code: string) { return this.go('claimGift', [userId, code], { amount: 5, balance: 12, duplicate: false }); }
  /** a test sets this to answer the friend's view (own, taken, expired); null = an open link from someone else */
  giftAnswer: { amount: number; status: 'open' | 'claimed' | 'expired'; expiresAt: string; fromUserId: number; toUserId: number | null } | null = null;
  async giftInfo(code: string) { return this.go('giftInfo', [code], this.giftAnswer ?? { amount: 5, status: 'open' as const, expiresAt: '2027-01-08T00:00:00.000Z', fromUserId: 1, toUserId: null }); }
  async rating(userId: number, kind: MarathonKind, page: number) { return this.go('rating', [userId, kind, page], { ...this.ratings[kind], page }); }
}

export function connect() {
  return postgres(inject('botUrl'), { max: 40, onnotice: () => {} });
}

/** Since ARCHA.32 everybody sees Uzbek until they choose a language. Most older tests were written against English, so `setup()` stores English for the default user U unless `lang: null` is given. */
export function setup(o: { state?: StatePort; points?: PointsPort; support?: SupportPort; ledger?: LedgerPort; payRetryDelaysMs?: number[]; payQueue?: PayQueuePort; startAnimation?: string; banners?: import('../src/banner.js').BannerStore; memoryState?: boolean; lang?: Lang | null; commandsPerMinute?: number; commandWindowSeconds?: number; now?: Date; card?: import('../src/card-ports.js').CardDeps; groupGame?: (tg: FakeTelegram) => import('../src/group-game.js').GroupGame } = {}) {
  const sql = connect();
  const tg = new FakeTelegram();
  const ledger = (o.ledger ?? new FakeLedger()) as FakeLedger;
  const api = new FakeApi();
  const bot = createBot({ token: '123:test-token', username: USERNAME, baseUrl: BASE, ledger, api, tg, payRetryDelaysMs: o.payRetryDelaysMs ?? [0, 0], ...(o.payQueue ? { payQueue: o.payQueue } : {}), ...(o.support ? { support: o.support } : {}), ...(o.points ? { points: o.points } : {}), ...(o.startAnimation ? { startAnimation: o.startAnimation } : {}), ...(o.commandWindowSeconds ? { commandWindowSeconds: o.commandWindowSeconds } : {}), ...(o.banners ? { banners: o.banners } : {}), state: o.state ?? (o.memoryState ? memoryState() : pgState(sql)), ...(o.memoryState ? {} : { drafts: pgDrafts(sql) }), commandsPerMinute: o.commandsPerMinute ?? 1_000_000, now: () => o.now ?? SUMMER, ...(o.card ? { card: o.card } : {}), ...(o.groupGame ? { groupGame: o.groupGame(tg) } : {}) });
  const app = createApp({ sql, bot, tg, hmacKey: HMAC_KEY, webhookSecret: WEBHOOK_SECRET, webhookPathSecret: PATH_SECRET, ...(o.payQueue ? { payQueue: o.payQueue } : {}) });
  // every test starts with a clean memory of U (language, /stop, support step); the file's shared database would otherwise leak them from one test to the next
  // Any other person is given the same language the first time this file's bot sees them (they never chose one: the old tests expected English). `lang: null` turns all of it off.
  const seen = new Map<number, Promise<void>>();
  beforeEach(async () => {
    if (o.memoryState) return;
    seen.delete(U.id);
    await sql`delete from bot.user_state where user_id = ${U.id}`;
  });
  const seed = async (body: unknown) => {
    if (o.memoryState || o.lang === null || typeof body !== 'object' || body === null) return;
    const b = body as Record<string, { from?: { id?: number } } | undefined>;
    for (const k of ['message', 'callback_query', 'inline_query', 'pre_checkout_query', 'edited_message']) {
      const id = b[k]?.from?.id;
      if (typeof id !== 'number') continue;
      if (!seen.has(id)) seen.set(id, (async () => { if (!(await pgState(sql).get(id)).lang) await pgState(sql).setLang(id, o.lang ?? 'en'); })());
      await seen.get(id);   // parallel updates of one person wait for the same seeding
    }
  };
  const post = async (body: unknown, opts: { path?: string; secret?: string | null } = {}) => { await seed(body); return app.request(`/tg/${opts.path ?? PATH_SECRET}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(opts.secret === null ? {} : { 'x-telegram-bot-api-secret-token': opts.secret ?? WEBHOOK_SECRET }) },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }); };
  /** Deliver an update through the webhook and wait for background processing. */
  const deliver = async (update: object) => {
    const r = await post(update);
    await app.drain();
    return r;
  };
  const notify = (body: unknown, headers?: Record<string, string>) => {
    const raw = typeof body === 'string' ? body : JSON.stringify(body);
    return app.request('/internal/notify', { method: 'POST', headers: headers ?? signedHeaders(HMAC_KEY, raw), body: raw });
  };
  return { sql, tg, ledger, api, bot, app, post, deliver, notify, state: o.memoryState ? undefined : pgState(sql) };
}

let nextId = Math.floor(Math.random() * 1e9);
export const uid = () => ++nextId;
/** A date far from New Year: the countdown is hidden, so older tests see the plain /start text. */
export const SUMMER = new Date('2026-06-01T12:00:00Z');
export const U = { id: 4242, is_bot: false, first_name: 'Ali', language_code: 'en' };

export function msg(text: string, o: { chat?: 'private' | 'group'; from?: typeof U; updateId?: number } = {}) {
  const chatType = o.chat ?? 'private';
  const from = o.from ?? U;
  const entities = text.startsWith('/') ? [{ type: 'bot_command', offset: 0, length: text.split(/\s/)[0]!.length }] : undefined;
  return {
    update_id: o.updateId ?? uid(),
    message: { message_id: 1, date: 1, chat: chatType === 'private' ? { id: from.id, type: 'private', first_name: 'Ali' } : { id: -1001, type: 'group', title: 'g' },
      from, text, ...(entities ? { entities } : {}) },
  };
}

export const newTreeId = () => randomUUID();
