import type { CardDesign, CardKind, CardStyle, PortraitStyle } from '@archajon/shared';
import type { Button } from './ports.js';

/** What the bot remembers while a person makes a card (bot.user_state.data.card). */
export interface CardDraft {
  step: 'name' | 'kind' | 'design' | 'style' | 'ready' | 'rename' | 'sign' | 'ownwish' | 'ptstyle' | 'ptcustom' | 'ptconsent' | 'ptphoto' | 'ptpay';
  name?: string;
  kind?: CardKind;
  design?: CardDesign;
  style?: CardStyle;
  /** the sender's name for the sign-off ("Hurmat bilan, {sign}"); null: no sign-off; absent (a draft made before ARCHA.64): none */
  sign?: string | null;
  /** K7, the AI portrait: the chosen style (or `custom` with ptPrompt), the stored selfie (a name the API made) and the sample album messages */
  ptStyle?: PortraitStyle | 'custom';
  ptPrompt?: string;
  ptRef?: string;
  albumIds?: number[];
  /** decision 80: the flow started by rewriting the /start message (msgId is that message); cancel puts the /start view back */
  startMsg?: boolean;
  /** the lettering collage message of the style question (removed when the style is chosen) */
  fontId?: number;
  /** index into CARD_WISHES[lang][kind]; -1 while `wish` is an AI wish */
  wishIdx: number;
  wish?: string;
  /** the bot's own message of the flow: a text while the person chooses, the picture afterwards (edited in place) */
  msgId?: number;
  /** a side message of the flow (the new-name question, the design list of a finished card): removed when it is answered */
  promptId?: number;
  /** Telegram file_id of the last picture: what "📤 Yuborish" sends (inline) */
  fileId?: string;
  /** the caption of that picture (carries the viral link unless Pro switched the mark off) */
  caption?: string;
}

export interface CardState { pro: boolean; designs: string[]; videoFree: boolean }
export type CardJobStart = { ok: true; jobId: string; charged: number } | { ok: false; error: 'INSUFFICIENT_POINTS' | 'DESIGN_LOCKED' | 'TEXT_BLOCKED' | 'RATE_LIMITED' | 'UNAVAILABLE' };
export type CardJobState = { state: 'queued' | 'running' | 'done' | 'failed' | 'rejected'; text: string | null; hasFile: boolean };

/** Port to the API's /internal/users/:id/card routes. Every money rule lives behind it (ledger, entitlements, limits). Throws on transport failure. */
export interface CardApi {
  state(userId: number): Promise<CardState>;
  /** The Stars invoice link of a premium design. error: the person already owns it. */
  unlock(userId: number, design: CardDesign, lang: string): Promise<{ ok: true; link: string; stars: number } | { ok: false; error: 'OWNED' | 'UNAVAILABLE' }>;
  startJob(userId: number, job:
    | { kind: 'card_image' | 'card_video' | 'card_preview'; params: { name: string; recipientKind: CardKind; language: string; design: CardDesign; style: CardStyle; wish: string; mark: boolean; signature: string | null }; key: string }
    | { kind: 'card_fonts'; params: { name: string; design: CardDesign; language: string }; key: string }
    | { kind: 'card_designs'; params: Record<string, never>; key: string }
    | { kind: 'card_wish'; params: { recipientKind: CardKind; language: string }; key: string; free: boolean }): Promise<CardJobStart>;
  /** ARCHA.64 K3: the Stars invoice link of the small points pack for the full animation (8 Stars -> 2 points). */
  packInvoice(userId: number, pack: 'video' | 'portrait', lang: string): Promise<{ ok: true; link: string; stars: number } | { ok: false; error: 'UNAVAILABLE' }>;
  /** ARCHA.64 K7: stores the selfie (the API checks its real type and size and names the file). */
  uploadSelfie(userId: number, bytes: Uint8Array): Promise<{ ok: true; ref: string } | { ok: false; error: 'NOT_AN_IMAGE' | 'TOO_BIG' | 'RATE_LIMITED' | 'UNAVAILABLE' }>;
  /** ARCHA.64 K7: the AI portrait job (6 points through the ledger, unless the Stars pack was bought first). */
  startPortrait(userId: number, job: { style: PortraitStyle | 'custom'; prompt?: string; ref: string; language: string; key: string }): Promise<CardJobStart>;
  /** Opens every premium design for points (the ledger prices and books it). Stars go through `unlock`. */
  unlockPoints(userId: number, key: string): Promise<{ ok: true } | { ok: false; error: 'INSUFFICIENT_POINTS' | 'OWNED' | 'UNAVAILABLE' }>;
  job(userId: number, jobId: string, o: { key?: string; lang?: string }): Promise<CardJobState>;
  file(userId: number, jobId: string): Promise<Uint8Array>;
}

/** decision 82: a caption whose end (the `text`) is a link to `url`. */
export type CaptionLink = { text: string; url: string };

/** The Telegram calls of the card flow: media and in-place edits. 403 -> BlockedError. */
export interface CardTelegram {
  sendText(chatId: number, text: string, buttons?: Button[][]): Promise<number>;
  /** false when the message is gone or cannot be edited (the caller then sends a new one) */
  editText(chatId: number, messageId: number, text: string, buttons?: Button[][]): Promise<boolean>;
  /** `link`: the end of the caption is a text link to that URL (decision 82) */
  sendPhoto(chatId: number, bytes: Uint8Array, caption: string | undefined, buttons?: Button[][], link?: CaptionLink): Promise<{ messageId: number; fileId: string }>;
  /** decision 82: a picture the bot already has on Telegram, by its file_id */
  sendPhotoById(chatId: number, fileId: string, caption: string | undefined, buttons?: Button[][]): Promise<number>;
  /** decision 82: only the keyboard of a message the bot sent changes */
  editButtons(chatId: number, messageId: number, buttons: Button[][]): Promise<void>;
  /** replaces the picture of a message the bot sent; null when that message is gone */
  editPhoto(chatId: number, messageId: number, bytes: Uint8Array, caption: string | undefined, buttons?: Button[][], link?: CaptionLink): Promise<{ fileId: string } | null>;
  sendVideo(chatId: number, bytes: Uint8Array, caption: string | undefined, buttons?: Button[][], link?: CaptionLink): Promise<number>;
  /** idea 23: the same send, with the Telegram file_id of the video (kept for the Video share tile) */
  sendVideoKeep(chatId: number, bytes: Uint8Array, caption: string | undefined, buttons?: Button[][], link?: CaptionLink): Promise<{ messageId: number; fileId: string | null }>;
  deleteMessage(chatId: number, messageId: number): Promise<void>;
  /** ARCHA.64 K7: the sample pictures of the portrait styles, as one album (ids of its messages). */
  sendAlbum(chatId: number, items: Array<{ bytes: Uint8Array; caption?: string }>): Promise<number[]>;
  /** ARCHA.64 K7: the bytes of a photo the person sent (null: gone or not allowed). */
  downloadPhoto(fileId: string): Promise<Uint8Array | null>;
}

/** The bot's own memory of the card flow. */
export interface CardStore {
  get(userId: number): Promise<CardDraft | null>;
  set(userId: number, draft: CardDraft | null): Promise<void>;
  /** Pro's choice to leave the "@archajon_game" mark off; default false (mark on). */
  markOff(userId: number): Promise<boolean>;
  setMarkOff(userId: number, off: boolean): Promise<void>;
  /** Takes one of the `max` free AI wishes of `day`; false when they are used up. Atomic per person. */
  takeAiFree(userId: number, day: string, max: number): Promise<boolean>;
  /** Gives one back (the wish was not delivered). */
  giveBackAiFree(userId: number, day: string): Promise<void>;
  /** How many free AI wishes are left today. */
  aiFreeLeft(userId: number, day: string, max: number): Promise<number>;
}

export interface CardDeps {
  api: CardApi;
  tg: CardTelegram;
  store: CardStore;
  /** The AI wish button exists only when the worker has a language-model key (env CARD_AI_WISH=1). Without it the button is hidden. */
  aiWish: boolean;
  /** Milliseconds between two looks at a running job (tests: 0). */
  pollMs?: number;
  /** idea 23: the latest rendered card video of a person is remembered by its file_id (bot.user_state) */
  rememberVideo?: (userId: number, fileId: string) => Promise<void>;
  /** Longest wait for a picture / for an animation / for a wish / for a portrait, ms. */
  timeouts?: { image: number; video: number; wish: number; portrait?: number };
  /** The AI portrait exists only when the worker has an image-model key (env CARD_AI_PORTRAIT=1); the four sample pictures are given here. Without it the button is hidden. */
  portrait?: { samples: Record<PortraitStyle, Uint8Array> };
}

export type { Button };
