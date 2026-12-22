import type { FunnelEventName, GreetingLook } from '@archajon/shared';
import type { Lang } from './i18n.js';

export interface PreCheckoutInput { userId: number; invoicePayload: string; totalAmount: number; currency: string }
export type PreCheckoutResult = { ok: true } | { ok: false; error: string };
export interface PaidInput {
  userId: number;
  telegramChargeId: string;
  providerChargeId?: string;
  invoicePayload: string;
  totalAmount: number;
  subscriptionExpirationDate?: number;
  isRecurring?: boolean;
}

/** Port to services/ledger. Both calls throw on transport/5xx failure; the caller decides what the user sees. */
export interface LedgerPort {
  preCheckout(i: PreCheckoutInput): Promise<PreCheckoutResult>;
  /** Idempotent on the ledger side (UNIQUE telegram charge id). */
  paid(i: PaidInput): Promise<{ duplicate: boolean; /** ARCHA.61: the premium card design this payment unlocked */ design?: string }>;
}

export interface TreeSummary {
  treeId: string; title: string | null; guessCount: number; /** the owner's first name; null when the owner hides it (show_name_publicly) */ ownerName?: string | null | undefined;
  /** Decision 58 (own tree only): the best guesser; `name` null = hidden by the guesser ("anonymous friend"). Absent from an old API. */
  top?: { name: string | null; score: number; total?: number | undefined } | null | undefined;
  /** Decision 58 (own tree only): the next level and the friends it still needs; null at the top level. */
  next?: { level: 'silver' | 'gold' | 'diamond'; left: number } | null | undefined;
  /** Idea 43 (own tree only): how many trees the person has and their distinct friends over all of them. */
  trees?: number | undefined; friends?: number | undefined;
}
export interface UserStatus {
  exists: boolean; banned: boolean; language: string | null; notificationsOn: boolean; /** IANA zone the device reported (ARCHA.45); absent from an old API */ timezone?: string | null | undefined;
  /** Decision 56: questions answered (0..10) of the tree being created; null/absent = unknown */ draftAnswered?: number | null | undefined;
}

/** ARCHA.63: what the API answers about a person's letters (POST /internal/users/:id/letters). Dates arrive as ISO strings. */
export interface LettersStatus {
  hasTree: boolean; state: 'none' | 'waiting' | 'openingDay' | 'opened'; total: number; opened: number; closed: number; treeId: string | null; opensAt: string | null;
  /** when a letter to oneself written now opens (one New Year later than the others) */
  selfOpensAt: string | null;
  latestHint: { letter: string | null; words: string[] } | null;
  limits: { dailyLimit: number; usedToday: number; remaining: number; perTree: number; resetsAt: string; pro: boolean };
}
export type InboxLetter =
  | { id: number; opened: true; body: string; authorName: string | null; hintLetter: string | null; createdAt: string; self: boolean; blocked: boolean }
  | { id: number; opened: false; hintLetter: string | null; hintWords: string[]; createdAt: string; opensAt: string; self: boolean; blocked: boolean };
export interface SentLetter { id: number; treeId: string; recipientName: string | null; self: boolean; body: string; createdAt: string; opensAt: string; status: 'sealed' | 'opened'; openedByOwner: boolean; canDelete: boolean }
export interface LetterTarget { treeId: string; name: string | null }
/** Letters by link (migration 0046): no tree needed. The profile lets the API create the account row of someone who only used the bot. */
export interface LinkProfile { firstName: string; username?: string | undefined }
export type LinkReceived =
  | { id: number; opened: true; body: string; authorName: string | null; claimedAt: string; blocked: boolean }
  | { id: number; opened: false; hintLetter: string | null; hintWords: string[]; claimedAt: string; opensAt: string; blocked: boolean };
export interface LinkSent { id: number; code: string; body: string; anonymous: boolean; createdAt: string; opensAt: string | null; expiresAt: string; status: 'waiting' | 'expired' | 'sealed' | 'opened'; canDelete: boolean }
/** A refusal from the API: `code` is the error word (LETTER_LIMIT_DAY, BLOCKED, INSUFFICIENT_POINTS ...). */
export class LettersError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); this.name = 'LettersError'; }
}
/** A greeting being written: a recipient type, the envelope's name, and "now" or the New Year (ideas 16-18). */
export interface LinkGreeting { kind: 'mother' | 'father' | 'sweetheart' | 'friend' | 'teacher' | 'other'; name: string; opensNow: boolean; look?: GreetingLook | undefined }
/** What a claimed greeting says: the envelope, who sent it, and whether the reminder was asked for. */
export interface LinkGreetingInfo { kind: string; name: string | null; opensNow: boolean; reminderRequested: boolean; look?: string | undefined; sender: string }

export interface LettersApi {
  status(userId: number): Promise<LettersStatus>;
  inbox(userId: number): Promise<InboxLetter[]>;
  sent(userId: number): Promise<SentLetter[]>;
  targets(userId: number): Promise<{ targets: LetterTarget[]; ownTreeId: string | null }>;
  write(userId: number, treeId: string, body: string, self: boolean): Promise<{ id: number; opensAt: string; self: boolean; remaining: number }>;
  unlock(userId: number, letterId: number): Promise<{ opened: true; charged: number }>;
  unlockAll(userId: number): Promise<{ opened: number; charged: number }>;
  /** A Telegram Stars invoice link for one letter, or (null) for the whole box. */
  invoice(userId: number, letterId: number | null): Promise<{ link: string; stars: number }>;
  block(userId: number, letterId: number, on: boolean): Promise<void>;
  remove(userId: number, letterId: number): Promise<void>;
  linkCreate(userId: number, body: string, anonymous: boolean, profile: LinkProfile, greeting?: LinkGreeting): Promise<{ id: number; code: string; expiresAt: string; remaining: number }>;
  linkClaim(userId: number, code: string, profile: LinkProfile): Promise<{ status: 'claimed' | 'again'; id: number; anonymous: boolean; opensAt: string; greeting?: LinkGreetingInfo | null }>;
  /** the recipient of a sealed greeting asks for the reminder at its opening (only the recipient, once) */
  greetingReminder(userId: number, id: number): Promise<{ ok: boolean }>;
  /** the greeting_look switch: when off the bot shows no look step (every greeting is the default look) */
  greetingLookOn(userId: number): Promise<boolean>;
  linkList(userId: number): Promise<{ received: LinkReceived[]; sent: LinkSent[] }>;
  linkUnlock(userId: number, id: number): Promise<{ opened: true; charged: number }>;
  linkBlock(userId: number, id: number, on: boolean): Promise<void>;
  linkReport(userId: number, id: number): Promise<void>;
  /** A Telegram Stars invoice link to open one closed link letter. */
  linkInvoice(userId: number, id: number): Promise<{ link: string; stars: number }>;
  linkDelete(userId: number, id: number): Promise<void>;
  /** The chat copy of the Mini App gate: what a person still has to do (terms + privacy, age) before writing or taking a link letter. */
  gate(userId: number, profile: LinkProfile): Promise<{ consented: boolean; band: string | null; ageOk: boolean }>;
  /** Accepts the terms and the privacy policy at the version the API requires. */
  consent(userId: number, profile: LinkProfile): Promise<void>;
  /** Declares the age band once; 'blocked' = under 13 (the account data is wiped). */
  age(userId: number, band: 'under13' | '13_15' | '16_17' | '18plus', profile: LinkProfile): Promise<'ok' | 'same' | 'locked' | 'blocked'>;
}

/** Decision 53: a refusal of a gift reply; `code` is the API's error word (ALREADY_REPLIED, NOT_FOUND, TEXT_BLOCKED, RATE_LIMITED ...). */
export class GiftError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); this.name = 'GiftError'; }
}
export interface GiftsApi {
  /** The receiver's one reply to a gift (1-200 characters); throws GiftError. The sender is told by the API (notification kind gift_reply). */
  reply(userId: number, giftId: string, text: string): Promise<void>;
}

/** The letter being written in the chat: who it goes to ('self' or a tree id) and, once sent, its text. Lives 30 minutes (bot.user_state). */
export interface DraftPort {
  begin(userId: number, target: string, name: string): Promise<void>;
  get(userId: number): Promise<{ target: string; name: string; text: string | null } | null>;
  setText(userId: number, text: string): Promise<void>;
  /** true when there was a draft */
  clear(userId: number): Promise<boolean>;
}

/** Port to services/api. Needs internal endpoints that do not exist yet: see REQUESTED CHANGES. */
export type FindResult = { result: 'found'; tree: { treeId: string; title: string; guessCount: number; ownerName: string | null } } | { result: 'notfound' } | { result: 'limited' };
export interface ApiPort {
  /** idea 44: ties the channel to the admin's own tree. NO_TREE: the admin has none; CHANNEL_TAKEN: another admin has the channel */
  linkChannel(channelId: number, ownerId: number): Promise<{ treeId: string } | { error: 'NO_TREE' | 'CHANNEL_TAKEN' | 'FAILED' }>;
  /** ARCHA.63: the chat's letters. */
  letters: LettersApi;
  /** Decision 53: the reply to a gift written in the chat. */
  gifts: GiftsApi;
  /** Is the maintenance switch on (payments paused)? Asked before a Stars payment is let through. */
  maintenance(): Promise<boolean>;
  /** The caller's own tree, or null when the user has none. */
  getTreeByOwner(userId: number): Promise<TreeSummary | null>;
  /** Existence check for a deep-link tree id; null when unknown. Never returns answers. */
  getTree(treeId: string): Promise<(TreeSummary & { ownerId: number }) | null>;
  /** the guest's p_ link: the tree's title and the owner's public name (null when hidden); null for a token that is not valid any more. Optional so that older fakes still compile. */
  getGuestTree?(token: string): Promise<{ title: string; ownerName: string | null } | null>;
  /** idea 13: a tree by its number for this person (the same 30-an-hour limit as the Mini App). Optional for older fakes. */
  findTreeByNumber?(uid: number, n: string): Promise<FindResult>;
  /** The bot saw this person in the group (or saw them leave). Only the bot can know this: it is what lets them read the group's secrets. */
  confirmMember(chatId: number, userId: number, title: string | undefined, present: boolean): Promise<void>;
  /** ARCHA.32: ban and settings of a person; never creates an account (exists=false for someone who has not opened the Mini App). */
  userStatus(userId: number): Promise<UserStatus>;
  /** The language the person chose in the bot; returns false when they have no account yet. */
  setLanguage(userId: number, lang: string): Promise<boolean>;
  /** /stop and turn-back-on; returns false when they have no account yet (the bot keeps its own copy of the switch). */
  setNotifications(userId: number, on: boolean): Promise<boolean>;
  /** Idea 47: how friend answers arrive; false when they have no account yet. */
  setFriendMode(userId: number, mode: 'each' | 'digest' | 'off'): Promise<boolean>;
  /** The marketing source code of a first /start (src_<code>, or 'ref' for ref_<id>); the API keeps only the first one and creates no account. */
  recordSource(userId: number, src: string, referrerId?: number): Promise<boolean>;
  /** ARCHA.57 G2: people who made a tree (real players); the bot caches it. */
  playersCount(): Promise<number>;
  /** One anonymised funnel event (props are checked by the API against packages/shared/src/funnel.ts). Never throws into the caller: failures are swallowed there. */
  track(userId: number, name: FunnelEventName, props: Record<string, unknown>): Promise<void>;
}

export type ButtonStyle = 'primary' | 'success' | 'danger';
export type Button =
  | { text: string; url: string; style?: ButtonStyle }
  | { text: string; webApp: string; style?: ButtonStyle }
  | { text: string; callbackData: string; style?: ButtonStyle }
  | { text: string; switchInline: string; style?: ButtonStyle }
  /** decision 102 B: copies the text to the clipboard on the person's tap (Telegram copy_text) */
  | { text: string; copyText: string; style?: ButtonStyle };

export interface InlineResult { id: string; title: string; description?: string; text: string; buttons?: Button[][]; /** ARCHA.61: a picture the bot already sent (its file_id) instead of a text */ photo?: { fileId: string; caption?: string } }

/** The bot has been blocked by the user (HTTP 403). */
export class BlockedError extends Error {
  constructor() {
    super('bot blocked by user');
    this.name = 'BlockedError';
  }
}

/** Thin wrapper over bot.api so handlers are testable. */
export interface TelegramPort {
  /** `silent`: Bot API disable_notification (no sound or vibration on the phone). */
  sendMessage(chatId: number, text: string, buttons?: Button[][], opts?: { silent?: boolean }): Promise<void>;
  /** ARCHA.32 first message: an animation (file_id, https URL or `file:<local path>`, uploaded) with the text as caption.
   *  Resolves to Telegram's file_id of the sent animation when the transport knows it. */
  sendAnimation(chatId: number, animation: string, caption: string, buttons?: Button[][]): Promise<string | void>;
  /** a photo: `file:<local path>` (uploaded) or a Telegram file_id (sent again, no upload). Resolves to the file_id of the sent photo when the transport knows it. */
  sendPhoto(chatId: number, photo: string, caption: string, buttons?: Button[][]): Promise<string | void>;
  /** several photos as one album (one message): each `photo` as in sendPhoto, its own caption. Resolves to each photo's file_id, in order. */
  sendAlbum(chatId: number, photos: { photo: string; caption: string }[]): Promise<(string | undefined)[]>;
  answerCallbackQuery(id: string, text?: string): Promise<void>;
  /** idea 44: the user ids of a chat's administrators; null when Telegram does not answer */
  chatAdminIds(chatId: number): Promise<number[] | null>;
  /** idea 44: the bot is an administrator of the chat with the right to post there */
  botCanPost(chatId: number): Promise<boolean>;
  /** ARCHA.56: replaces the inline buttons of a message the bot sent (an empty list removes them). */
  editButtons(chatId: number, messageId: number, buttons: Button[][]): Promise<void>;
  /** ARCHA.58: replaces the text (or, for a media message, the caption) and the buttons of a message the bot sent. false = Telegram refuses (too old, not found): the caller sends a new message. */
  editMessage(chatId: number, messageId: number, text: string, buttons: Button[][], media: boolean, opts?: { boldFirstLine?: boolean }): Promise<boolean>;
  /** Owner 2026-12-20: replaces the animation of the first message (the language's banner) with its caption and buttons.
   *  Resolves to the new file_id when known; false = Telegram refuses (too old, not found). */
  editAnimation?(chatId: number, messageId: number, animation: string, caption: string, buttons: Button[][]): Promise<string | void | false>;
  /** ARCHA.58: removes a message the bot sent (the /lang menu's "Yopish"); a message that is already gone is not an error. */
  deleteMessage(chatId: number, messageId: number): Promise<void>;
  /** ARCHA.62 B2: a one-time reply keyboard whose only button is Telegram's own friend picker; the answer arrives as a `users_shared` message carrying `requestId`. */
  sendUserPicker(chatId: number, text: string, buttonText: string, requestId: number): Promise<void>;
  /** ARCHA.56: this chat's menu button (left of the composer) opens the Mini App with this text. */
  setMenuButton(chatId: number, text: string, url: string): Promise<void>;
  answerPreCheckoutQuery(id: string, ok: boolean, errorMessage?: string): Promise<void>;
  answerInlineQuery(id: string, results: InlineResult[], cacheTime: number): Promise<void>;
  /** Decision 81: like sendMessage, but resolves to the id of the message sent (the group game edits its messages in place). */
  sendMessageWithId?(chatId: number, text: string, buttons?: Button[][]): Promise<number>;
  /** Decision 81: may this person press the group game's "Boshlash" (is a group admin or creator)? A failure answers false. */
  isChatAdmin?(chatId: number, userId: number): Promise<boolean>;
}

/** The bot's own memory of a person (bot.user_state): the language they chose, the /stop switch, and the per-user command rate limit. */
export interface StatePort {
  get(userId: number): Promise<{ lang: Lang | null; notifyOff: boolean }>;
  setLang(userId: number, lang: Lang): Promise<void>;
  /** Returns true when the value changed. */
  setNotifyOff(userId: number, off: boolean): Promise<boolean>;
  /** idea 2+3 sharing: the Telegram file id of the owner's latest result picture (an opaque id, no tree and no name). Optional for older fakes. */
  setPicture?(userId: number, fileId: string): Promise<void>;
  pictureOf?(userId: number): Promise<string | null>;
  /** idea 23: the file_id of the latest rendered card video */
  setVideo?(userId: number, fileId: string): Promise<void>;
  videoOf?(userId: number): Promise<string | null>;
  /** idea 51: per-group consent of the owner (on) and the tree last announced there (tree). Off by default. */
  elonGet?(userId: number, chatId: number): Promise<{ on: boolean; tree: string | null; gen: number }>;
  elonSet?(userId: number, chatId: number, patch: { on?: boolean; tree?: string | null; gen?: number }): Promise<void>;
  /** True when the call is allowed (counted in fixed windows; bot.hit_rate_limit in production). */
  hit(key: string, windowSeconds: number, max: number): Promise<boolean>;
}

export interface QueuedPayment { key: string; userId: number; attempts: number; input: PaidInput }
export interface PayQueueStats { pending: number; failed: number; oldestPendingSeconds: number | null; expiredPreCheckout24h: number }

/** Durable retry queue for payments the ledger could not take right away (bot.pending_payments in production). */
export interface PayQueuePort {
  /** Stores the payment before the first ledger call; false when this charge is already queued (a duplicate delivery). `graceSeconds`: the worker leaves it alone while the handler tries inline. */
  enqueuePaid(i: PaidInput, graceSeconds: number): Promise<boolean>;
  /** A pre_checkout_query whose ledger call failed: only recorded, it cannot be retried after the 10 s Telegram allows. */
  notePreCheckout(queryId: string, i: PreCheckoutInput): Promise<void>;
  done(key: string): Promise<void>;
  /** Takes the due items (counting the attempt). */
  claim(n: number): Promise<QueuedPayment[]>;
  /** The attempt failed: 'pending' (retry later, capped exponential backoff) or 'failed' (attempt cap reached). */
  retry(key: string, error: string): Promise<'pending' | 'failed' | null>;
  /** Failed items the owner has not been told about; `alerted` marks one as told. */
  unalerted(n: number): Promise<QueuedPayment[]>;
  alerted(key: string): Promise<void>;
  stats(): Promise<PayQueueStats>;
}

/** ARCHA.62: what the points screens of the chat need. Money rules stay in the ledger; the API checks the person and maps the answer. */
export interface PointsHome { balance: number; referral: { count: number; points: number }; pro: { active: boolean; until: string | null } }
export type ChatSpendItem = 'pro_30d' | 'all_tree_designs' | 'all_card_designs';
export type MarathonKind = 'guesses' | 'invites';
export interface RatingPage { day: string; kind: MarathonKind; page: number; pages: number; total: number; rows: { rank: number; name: string; score: number; mine: boolean }[]; me: { rank: number; score: number } | null }
/** The API refused with a code the screen can explain (INSUFFICIENT_POINTS, TRANSFER_DAILY_LIMIT ...); anything else is a plain Error. */
export class PointsError extends Error {
  constructor(readonly code: string) { super(`points: ${code}`); this.name = 'PointsError'; }
}
export interface PointsPort {
  home(userId: number): Promise<PointsHome>;
  /** `key` identifies ONE press of a confirm button: a second press with the same key charges nothing more. */
  spend(userId: number, itemId: ChatSpendItem, key: string): Promise<{ charged: number; balance: number; duplicate: boolean; proUntil: string | null }>;
  invoice(userId: number, packId: string): Promise<{ link: string; stars: number; points: number }>;
  /** decision 92 A: holds `amount` in a new gift link (the same key on the same confirm screen = the same link). Refusals: INSUFFICIENT_POINTS, TRANSFER_DAILY_LIMIT. */
  gift(userId: number, amount: number, key: string): Promise<{ code: string; expiresAt: string; balance: number; duplicate: boolean }>;
  /** the first other person to open a link gets its points. Refusals: GIFT_NOT_FOUND, GIFT_CLAIMED, GIFT_SELF, GIFT_EXPIRED. */
  claimGift(userId: number, code: string): Promise<{ amount: number; balance: number; duplicate: boolean }>;
  /** what a link is worth and whether it is still open (a link opened by a stranger is not shown to them in detail: only amount and status). */
  giftInfo(code: string): Promise<{ amount: number; status: 'open' | 'claimed' | 'expired'; expiresAt: string; fromUserId: number; toUserId: number | null }>;
  rating(userId: number, kind: MarathonKind, page: number): Promise<RatingPage>;
}

/** Qorbobo (Secret Santa): the bot's /sovga in a group asks the API for the group's open room (HMAC door /internal/santa/group-rooms). */
export interface SantaRoomRef { roomId: string; inviteCode: string; title: string; created: boolean }
export interface SantaApi { openGroupRoom(chatId: number, organizerId: number): Promise<SantaRoomRef> }

/** Decision 81: what the group game asks of the API (HMAC doors /internal/group-game/*). */
export interface GameQuestion { body: string; options: string[]; own: boolean }
export interface GroupGameApi {
  /** One question per entry of `userIds` (the person each round is about), in the same order; the group's language, or the person's own tree questions. */
  questions(lang: Lang, userIds: number[]): Promise<GameQuestion[]>;
  /** Books the place's points (5/3/1) once per (game, person). `refused` = the ledger's daily limit or a banned person: final. `hasAccount` false = the person has not opened the bot yet. */
  reward(gameId: string, userId: number, place: 1 | 2 | 3): Promise<{ status: 'paid' | 'duplicate' | 'refused'; hasAccount: boolean }>;
}
