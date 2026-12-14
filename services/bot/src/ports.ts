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

export interface TreeSummary { treeId: string; title: string | null; guessCount: number }

/** Port to services/api. Needs internal endpoints that do not exist yet: see REQUESTED CHANGES. */
export interface ApiPort {
  /** The caller's own tree, or null when the user has none. */
  getTreeByOwner(userId: number): Promise<TreeSummary | null>;
  /** Existence check for a deep-link tree id; null when unknown. Never returns answers. */
  getTree(treeId: string): Promise<(TreeSummary & { ownerId: number }) | null>;
  /** The bot saw this person in the group (or saw them leave). Only the bot can know this: it is what lets them read the group's secrets. */
  confirmMember(chatId: number, userId: number, title: string | undefined, present: boolean): Promise<void>;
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
  answerCallbackQuery(id: string, text?: string): Promise<void>;
  answerPreCheckoutQuery(id: string, ok: boolean, errorMessage?: string): Promise<void>;
  answerInlineQuery(id: string, results: InlineResult[], cacheTime: number): Promise<void>;
}
