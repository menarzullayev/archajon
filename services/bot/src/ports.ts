import type { FunnelEventName } from '@archajon/shared';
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
  paid(i: PaidInput): Promise<{ duplicate: boolean }>;
}

export interface TreeSummary { treeId: string; title: string | null; guessCount: number; /** the owner's first name; null when the owner hides it (show_name_publicly) */ ownerName?: string | null | undefined }
export interface UserStatus { exists: boolean; banned: boolean; language: string | null; notificationsOn: boolean }

/** Port to services/api. Needs internal endpoints that do not exist yet: see REQUESTED CHANGES. */
export interface ApiPort {
  /** The caller's own tree, or null when the user has none. */
  getTreeByOwner(userId: number): Promise<TreeSummary | null>;
  /** Existence check for a deep-link tree id; null when unknown. Never returns answers. */
  getTree(treeId: string): Promise<(TreeSummary & { ownerId: number }) | null>;
  /** The bot saw this person in the group (or saw them leave). Only the bot can know this: it is what lets them read the group's secrets. */
  confirmMember(chatId: number, userId: number, title: string | undefined, present: boolean): Promise<void>;
  /** ARCHA.32: ban and settings of a person; never creates an account (exists=false for someone who has not opened the Mini App). */
  userStatus(userId: number): Promise<UserStatus>;
  /** The language the person chose in the bot; returns false when they have no account yet. */
  setLanguage(userId: number, lang: string): Promise<boolean>;
  /** /stop and turn-back-on; returns false when they have no account yet (the bot keeps its own copy of the switch). */
  setNotifications(userId: number, on: boolean): Promise<boolean>;
  /** One anonymised funnel event (props are checked by the API against packages/shared/src/funnel.ts). Never throws into the caller: failures are swallowed there. */
  track(userId: number, name: FunnelEventName, props: Record<string, unknown>): Promise<void>;
}

export type ButtonStyle = 'primary' | 'success' | 'danger';
export type Button =
  | { text: string; url: string; style?: ButtonStyle }
  | { text: string; webApp: string; style?: ButtonStyle }
  | { text: string; callbackData: string; style?: ButtonStyle }
  | { text: string; switchInline: string; style?: ButtonStyle };

export interface InlineResult { id: string; title: string; description?: string; text: string; buttons?: Button[][] }

/** The bot has been blocked by the user (HTTP 403). */
export class BlockedError extends Error {
  constructor() {
    super('bot blocked by user');
    this.name = 'BlockedError';
  }
}

/** Thin wrapper over bot.api so handlers are testable. */
export interface TelegramPort {
  sendMessage(chatId: number, text: string, buttons?: Button[][]): Promise<void>;
  /** ARCHA.32 first message: an animation (file_id or https URL) with the text as caption. */
  sendAnimation(chatId: number, animation: string, caption: string, buttons?: Button[][]): Promise<void>;
  answerCallbackQuery(id: string, text?: string): Promise<void>;
  answerPreCheckoutQuery(id: string, ok: boolean, errorMessage?: string): Promise<void>;
  answerInlineQuery(id: string, results: InlineResult[], cacheTime: number): Promise<void>;
}

/** The bot's own memory of a person (bot.user_state): the language they chose, the /stop switch, and the per-user command rate limit. */
export interface StatePort {
  get(userId: number): Promise<{ lang: Lang | null; notifyOff: boolean }>;
  setLang(userId: number, lang: Lang): Promise<void>;
  /** Returns true when the value changed. */
  setNotifyOff(userId: number, off: boolean): Promise<boolean>;
  /** True when the call is allowed (counted in fixed windows; bot.hit_rate_limit in production). */
  hit(key: string, windowSeconds: number, max: number): Promise<boolean>;
}
