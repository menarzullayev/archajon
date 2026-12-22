import { GrammyError, InputFile, type Api } from 'grammy';
import type { InlineKeyboardMarkup } from 'grammy/types';
import { z } from 'zod';
import { customEmojiEntities, splitLeadingEmoji } from './emoji.js';
import { signedHeaders } from './hmac.js';
import { isLoadTestParams } from './load-test-guard.js';
import type { CaptionLink, CardApi, CardJobStart, CardTelegram } from './card-ports.js';
import {
  BlockedError, GiftError, type GameQuestion, type GroupGameApi, LettersError, PointsError, type ApiPort, type Button, type InboxLetter, type LetterTarget, type LettersStatus, type LinkReceived, type LinkSent, type SentLetter, type InlineResult, type LedgerPort, type PaidInput, type PointsPort, type PreCheckoutInput,
  type PreCheckoutResult, type TelegramPort, type TreeSummary,
  type SantaApi,
  type SantaRoomRef,
} from './ports.js';

type Fetch = typeof fetch;

async function signedPost(fetchImpl: Fetch, key: string, url: string, body: unknown, timeoutMs: number): Promise<unknown> {
  const raw = JSON.stringify(body);
  const res = await fetchImpl(url, { method: 'POST', headers: signedHeaders(key, raw), body: raw, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`internal call failed (HTTP ${res.status})`);
  return res.json();
}

export function httpLedger(baseUrl: string, hmacKey: string, fetchImpl: Fetch = fetch): LedgerPort {
  return {
    async preCheckout(i: PreCheckoutInput): Promise<PreCheckoutResult> {
      // Telegram allows 10 s in total; leave headroom for the answer call.
      const j = z.union([z.object({ ok: z.literal(true) }), z.object({ ok: z.literal(false), error: z.string() })])
        .parse(await signedPost(fetchImpl, hmacKey, `${baseUrl}/v1/stars/pre-checkout`, i, 7000));
      return j;
    },
    async paid(i: PaidInput) {
      const j = z.object({ duplicate: z.boolean(), design: z.string().optional() }).parse(await signedPost(fetchImpl, hmacKey, `${baseUrl}/v1/stars/paid`, i, 15000));
      return { duplicate: j.duplicate, ...(j.design ? { design: j.design } : {}) };
    },
  };
}

async function signedGet(fetchImpl: Fetch, key: string, url: string): Promise<unknown | null> {
  const res = await fetchImpl(url, { headers: signedHeaders(key, ''), signal: AbortSignal.timeout(3000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`internal call failed (HTTP ${res.status})`);
  return res.json();
}

/** ARCHA.62: the points doors of the API. A refusal carries its code (`{error}`) so the screen can say why; the code is never shown raw. */
const PointsHome = z.object({ balance: z.number().int(), referral: z.object({ count: z.number().int(), points: z.number().int() }), pro: z.object({ active: z.boolean(), until: z.string().nullable() }) });
const Rating = z.object({ day: z.string(), kind: z.enum(['guesses', 'invites']), page: z.number().int(), pages: z.number().int(), total: z.number().int(), rows: z.array(z.object({ rank: z.number().int(), name: z.string(), score: z.number().int(), mine: z.boolean() })), me: z.object({ rank: z.number().int(), score: z.number().int() }).nullable() });
export function httpPoints(baseUrl: string, hmacKey: string, fetchImpl: Fetch = fetch): PointsPort {
  const call = async (method: 'GET' | 'POST', path: string, body?: unknown, timeoutMs = 8000): Promise<unknown> => {
    const raw = body === undefined ? '' : JSON.stringify(body);
    const res = await fetchImpl(`${baseUrl}${path}`, { method, headers: signedHeaders(hmacKey, raw), ...(method === 'POST' ? { body: raw } : {}), signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) {
      const j = (await res.json().catch(() => null)) as { error?: unknown } | null;
      throw typeof j?.error === 'string' ? new PointsError(j.error) : new Error(`internal call failed (HTTP ${res.status})`);
    }
    return res.json();
  };
  return {
    async home(userId) { return PointsHome.parse(await call('GET', `/internal/users/${userId}/points`)); },
    async spend(userId, itemId, key) {
      return z.object({ charged: z.number().int(), balance: z.number().int(), duplicate: z.boolean(), proUntil: z.string().nullable() }).parse(await call('POST', `/internal/users/${userId}/points/spend`, { itemId, key }, 15000));
    },
    async invoice(userId, packId) {
      return z.object({ link: z.string().url(), stars: z.number().int(), points: z.number().int() }).parse(await call('POST', `/internal/users/${userId}/points/invoice`, { packId }, 10000));
    },
    async gift(userId, amount, key) {
      return z.object({ code: z.string(), expiresAt: z.string(), balance: z.number().int(), duplicate: z.boolean() }).parse(await call('POST', `/internal/users/${userId}/gifts`, { amount, key }, 15000));
    },
    async claimGift(userId, code) {
      return z.object({ amount: z.number().int(), balance: z.number().int(), duplicate: z.boolean() }).parse(await call('POST', `/internal/users/${userId}/gifts/${code}/claim`, {}, 15000));
    },
    async giftInfo(code) {
      return z.object({ amount: z.number().int(), status: z.enum(['open', 'claimed', 'expired']), expiresAt: z.string(), fromUserId: z.number().int(), toUserId: z.number().int().nullable() }).parse(await call('GET', `/internal/gifts/${code}`));
    },
    async rating(userId, kind, page) { return Rating.parse(await call('GET', `/internal/users/${userId}/marathon?kind=${kind}&page=${page}`)); },
  };
}

const FindResult = z.discriminatedUnion('result', [
  z.object({ result: z.literal('found'), tree: z.object({ treeId: z.string().uuid(), title: z.string(), guessCount: z.number().int(), ownerName: z.string().nullable() }) }),
  z.object({ result: z.literal('notfound') }),
  z.object({ result: z.literal('limited') }),
]);
const GuestTree = z.object({ title: z.string(), ownerName: z.string().nullable() });
const Tree = z.object({
  treeId: z.string().uuid(), title: z.string().nullable(), guessCount: z.number().int().min(0), ownerId: z.number().int(), ownerName: z.string().nullable().optional(),
  // decision 58: only the own-tree route sends these
  top: z.object({ name: z.string().nullable(), score: z.number().int().min(0), total: z.number().int().min(1).optional() }).nullable().optional(),
  next: z.object({ level: z.enum(['silver', 'gold', 'diamond']), left: z.number().int().min(1) }).nullable().optional(),
  trees: z.number().int().min(0).optional(), friends: z.number().int().min(0).optional(),
});
const Status = z.object({ exists: z.boolean(), banned: z.boolean(), language: z.string().nullable(), notificationsOn: z.boolean(), timezone: z.string().nullable().optional(), draftAnswered: z.number().int().min(0).max(10).nullable().optional() });
const Updated = z.object({ updated: z.boolean() });

/** One letters op: the answer, or a LettersError carrying the API's error word (the body of a refusal is {error: CODE}). */
async function lettersCall(fetchImpl: Fetch, key: string, baseUrl: string, userId: number, op: Record<string, unknown>): Promise<unknown> {
  const raw = JSON.stringify(op);
  const res = await fetchImpl(`${baseUrl}/internal/users/${userId}/letters`, { method: 'POST', headers: signedHeaders(key, raw), body: raw, signal: AbortSignal.timeout(8000) });
  if (!res.ok) {
    const code = await res.json().then((j) => (typeof (j as { error?: unknown }).error === 'string' ? (j as { error: string }).error : 'ERROR'), () => 'ERROR');
    throw new LettersError(res.status, code);
  }
  return res.json();
}
const IsoDate = z.string();
const LetterStatusSchema: z.ZodType<LettersStatus> = z.object({
  hasTree: z.boolean(), state: z.enum(['none', 'waiting', 'openingDay', 'opened']), total: z.number().int(), opened: z.number().int(), closed: z.number().int(), treeId: z.string().nullable(), opensAt: IsoDate.nullable(), selfOpensAt: IsoDate.nullable(),
  latestHint: z.object({ letter: z.string().nullable(), words: z.array(z.string()) }).nullable(),
  limits: z.object({ dailyLimit: z.number().int(), usedToday: z.number().int(), remaining: z.number().int(), perTree: z.number().int(), resetsAt: IsoDate, pro: z.boolean() }),
});
const InboxSchema: z.ZodType<{ letters: InboxLetter[] }> = z.object({ letters: z.array(z.union([
  z.object({ id: z.number().int(), opened: z.literal(true), body: z.string(), authorName: z.string().nullable(), hintLetter: z.string().nullable(), createdAt: IsoDate, self: z.boolean(), blocked: z.boolean() }),
  z.object({ id: z.number().int(), opened: z.literal(false), hintLetter: z.string().nullable(), hintWords: z.array(z.string()), createdAt: IsoDate, opensAt: IsoDate, self: z.boolean(), blocked: z.boolean() }),
])) });
const SentSchema: z.ZodType<{ letters: SentLetter[] }> = z.object({ letters: z.array(z.object({
  id: z.number().int(), treeId: z.string(), recipientName: z.string().nullable(), self: z.boolean(), body: z.string(), createdAt: IsoDate, opensAt: IsoDate,
  status: z.enum(['sealed', 'opened']), openedByOwner: z.boolean(), canDelete: z.boolean() })) });
const LinkListSchema: z.ZodType<{ received: LinkReceived[]; sent: LinkSent[] }> = z.object({
  received: z.array(z.union([
    z.object({ id: z.number().int(), opened: z.literal(true), body: z.string(), authorName: z.string().nullable(), claimedAt: IsoDate, blocked: z.boolean() }),
    z.object({ id: z.number().int(), opened: z.literal(false), hintLetter: z.string().nullable(), hintWords: z.array(z.string()), claimedAt: IsoDate, opensAt: IsoDate, blocked: z.boolean() }),
  ])),
  sent: z.array(z.object({ id: z.number().int(), code: z.string(), body: z.string(), anonymous: z.boolean(), createdAt: IsoDate, opensAt: IsoDate.nullable(), expiresAt: IsoDate, status: z.enum(['waiting', 'expired', 'sealed', 'opened']), canDelete: z.boolean() })),
});
const TargetsSchema: z.ZodType<{ targets: LetterTarget[]; ownTreeId: string | null }> = z.object({ targets: z.array(z.object({ treeId: z.string(), name: z.string().nullable() })), ownTreeId: z.string().nullable() });

/** Qorbobo (Secret Santa): the group's open room for /sovga (one room per group, the same one for every later /sovga). */
export function httpSanta(baseUrl: string, hmacKey: string, fetchImpl: Fetch = fetch): SantaApi {
  const Ref = z.object({ roomId: z.string().uuid(), inviteCode: z.string().regex(/^[A-Za-z0-9]{10}$/), title: z.string(), created: z.boolean() });
  return {
    openGroupRoom: async (chatId, organizerId) => Ref.parse(await signedPost(fetchImpl, hmacKey, `${baseUrl}/internal/santa/group-rooms`, { chatId, organizerId }, 8000)) satisfies SantaRoomRef,
  };
}

export function httpApi(baseUrl: string, hmacKey: string, fetchImpl: Fetch = fetch): ApiPort {
  const op = (userId: number, body: Record<string, unknown>) => lettersCall(fetchImpl, hmacKey, baseUrl, userId, body);
  return {
    letters: {
      status: async (u) => LetterStatusSchema.parse(await op(u, { op: 'status' })),
      inbox: async (u) => InboxSchema.parse(await op(u, { op: 'inbox' })).letters,
      sent: async (u) => SentSchema.parse(await op(u, { op: 'sent' })).letters,
      targets: async (u) => TargetsSchema.parse(await op(u, { op: 'targets' })),
      write: async (u, treeId, body, self) => z.object({ id: z.number().int(), opensAt: IsoDate, self: z.boolean(), remaining: z.number().int() }).parse(await op(u, { op: 'write', treeId, body, ...(self ? { self: true } : {}) })),
      unlock: async (u, letterId) => z.object({ opened: z.literal(true), charged: z.number().int() }).parse(await op(u, { op: 'unlock', letterId })),
      unlockAll: async (u) => z.object({ opened: z.number().int(), charged: z.number().int() }).parse(await op(u, { op: 'unlockAll' })),
      invoice: async (u, letterId) => z.object({ link: z.string().url(), stars: z.number().int() }).parse(await op(u, { op: 'invoice', ...(letterId !== null ? { letterId } : {}) })),
      block: async (u, letterId, on) => { await op(u, { op: 'block', letterId, on }); },
      remove: async (u, letterId) => { await op(u, { op: 'delete', letterId }); },
      linkCreate: async (u, body, anonymous, profile, greeting) => z.object({ id: z.number().int(), code: z.string(), expiresAt: IsoDate, remaining: z.number().int() }).parse(await op(u, { op: 'linkCreate', body, anonymous, profile, ...(greeting ? { greeting } : {}) })),
      greetingReminder: async (u, id) => z.object({ ok: z.boolean() }).parse(await op(u, { op: 'greetingReminder', id })),
      greetingLookOn: async (u) => z.object({ on: z.boolean() }).parse(await op(u, { op: 'greetingLookOn' })).on,
      linkClaim: async (u, code, profile) => z.object({ status: z.enum(['claimed', 'again']), id: z.number().int(), anonymous: z.boolean(), opensAt: IsoDate, greeting: z.object({ kind: z.string(), name: z.string().nullable(), opensNow: z.boolean(), reminderRequested: z.boolean(), look: z.string().optional(), sender: z.string() }).nullable() }).parse(await op(u, { op: 'linkClaim', code, profile })),
      linkList: async (u) => LinkListSchema.parse(await op(u, { op: 'linkList' })),
      linkUnlock: async (u, id) => z.object({ opened: z.literal(true), charged: z.number().int() }).parse(await op(u, { op: 'linkUnlock', id })),
      linkBlock: async (u, id, on) => { await op(u, { op: 'linkBlock', id, on }); },
      linkInvoice: async (u, id) => z.object({ link: z.string().url(), stars: z.number().int() }).parse(await op(u, { op: 'linkInvoice', id })),
      linkReport: async (u, id) => { await op(u, { op: 'linkReport', id }); },
      linkDelete: async (u, id) => { await op(u, { op: 'linkDelete', id }); },
      gate: async (u, profile) => z.object({ consented: z.boolean(), band: z.string().nullable(), ageOk: z.boolean() }).parse(await op(u, { op: 'gate', profile })),
      consent: async (u, profile) => { await op(u, { op: 'consent', profile }); },
      age: async (u, band, profile) => z.object({ result: z.enum(['ok', 'same', 'locked', 'blocked']) }).parse(await op(u, { op: 'age', band, profile })).result,
    },
    gifts: {
      async reply(userId, giftId, text) {
        const raw = JSON.stringify({ giftId, text });
        const res = await fetchImpl(`${baseUrl}/internal/users/${userId}/gifts/reply`, { method: 'POST', headers: signedHeaders(hmacKey, raw), body: raw, signal: AbortSignal.timeout(8000) });
        if (!res.ok) throw new GiftError(res.status, await res.json().then((j) => (typeof (j as { error?: unknown }).error === 'string' ? (j as { error: string }).error : 'ERROR'), () => 'ERROR'));
      },
    },
    async maintenance() { return z.object({ on: z.boolean() }).parse(await signedGet(fetchImpl, hmacKey, `${baseUrl}/internal/maintenance`)).on; },
    async getTreeByOwner(userId): Promise<TreeSummary | null> {
      const j = await signedGet(fetchImpl, hmacKey, `${baseUrl}/internal/users/${userId}/tree`);
      return j === null ? null : Tree.parse(j);
    },
    async linkChannel(channelId, ownerId) {
      // idea 44: the signed PUT; the answers NO_TREE (404) and CHANNEL_TAKEN (409) are the outcomes, anything else is FAILED
      const raw = JSON.stringify({ ownerId });
      const res = await fetchImpl(`${baseUrl}/internal/channel-trees/${channelId}`, { method: 'PUT', headers: signedHeaders(hmacKey, raw), body: raw, signal: AbortSignal.timeout(5000) }).catch(() => null);
      if (!res) return { error: 'FAILED' as const };
      if (res.status === 409) return { error: 'CHANNEL_TAKEN' as const };
      if (res.status === 404) return { error: 'NO_TREE' as const };
      if (!res.ok) return { error: 'FAILED' as const };
      const j = z.object({ treeId: z.string().uuid() }).parse(await res.json());
      return { treeId: j.treeId };
    },
    async findTreeByNumber(uid, n) {
      return FindResult.parse(await signedPost(fetchImpl, hmacKey, `${baseUrl}/internal/find-number`, { uid, n }, 7000));
    },
    async getGuestTree(token) {
      const j = await signedGet(fetchImpl, hmacKey, `${baseUrl}/internal/guest-trees/${encodeURIComponent(token)}`);
      return j === null ? null : GuestTree.parse(j);
    },
    async getTree(treeId) {
      const j = await signedGet(fetchImpl, hmacKey, `${baseUrl}/internal/trees/${encodeURIComponent(treeId)}`);
      return j === null ? null : Tree.parse(j);
    },
    async confirmMember(chatId, userId, title, present) {
      z.object({ ok: z.literal(true) }).parse(await signedPost(fetchImpl, hmacKey, `${baseUrl}/internal/groups/${chatId}/members`, { userId, ...(title ? { title: title.slice(0, 100) } : {}), present }, 3000));
    },
    async userStatus(userId) {
      const j = await signedGet(fetchImpl, hmacKey, `${baseUrl}/internal/users/${userId}/status`);
      return Status.parse(j);
    },
    async setLanguage(userId, lang) {
      return Updated.parse(await signedPost(fetchImpl, hmacKey, `${baseUrl}/internal/users/${userId}/language`, { lang }, 3000)).updated;
    },
    async setNotifications(userId, on) {
      return Updated.parse(await signedPost(fetchImpl, hmacKey, `${baseUrl}/internal/users/${userId}/notifications`, { on }, 3000)).updated;
    },
    async setFriendMode(userId, mode) {
      return Updated.parse(await signedPost(fetchImpl, hmacKey, `${baseUrl}/internal/users/${userId}/friend-mode`, { mode }, 3000)).updated;
    },
    async recordSource(userId, src, referrerId) {
      return z.object({ recorded: z.boolean() }).parse(await signedPost(fetchImpl, hmacKey, `${baseUrl}/internal/users/${userId}/source`, { src, ...(referrerId ? { referrerId } : {}) }, 2000)).recorded;
    },
    async playersCount() {
      return z.object({ players: z.number().int().nonnegative() }).parse(await signedGet(fetchImpl, hmacKey, `${baseUrl}/internal/stats/players`)).players;
    },
    async track(userId, name, props) {
      // analytics must never hold up or break a reply
      await signedPost(fetchImpl, hmacKey, `${baseUrl}/internal/funnel`, { userId, name, props }, 2000).catch(() => {});
    },
  };
}

/** `rich` = coloured buttons and (when `emoji`) custom-emoji icons; the plain form is the retry when Telegram rejects them. */
function markup(rows: Button[][], rich: boolean, emoji: boolean) {
  return {
    inline_keyboard: rows.map((row) => row.map((b) => {
      const icon = rich && emoji ? splitLeadingEmoji(b.text) : null;
      return {
        text: icon ? icon.rest : b.text,
        ...('url' in b ? { url: b.url } : 'webApp' in b ? { web_app: { url: b.webApp } } : 'callbackData' in b ? { callback_data: b.callbackData } : 'copyText' in b ? { copy_text: { text: b.copyText } } : { switch_inline_query: b.switchInline }),
        ...(rich && b.style ? { style: b.style } : {}),
        ...(icon ? { icon_custom_emoji_id: icon.id } : {}),
      };
    })),
  };
}
const hasRich = (rows: Button[][] | undefined, emoji: boolean) => !!rows?.some((r) => r.some((b) => b.style || (emoji && splitLeadingEmoji(b.text))));
const entitiesOf = (text: string, emoji: boolean) => (emoji ? customEmojiEntities(text) : []);

/** 403 means the user blocked the bot or deactivated. */
function mapError(e: unknown): never {
  if (e instanceof GrammyError && e.error_code === 403) throw new BlockedError();
  throw e;
}

type ApiSubset = Pick<Api, 'getChatAdministrators' | 'getChatMember' | 'getMe' | 'sendMessage' | 'sendAnimation' | 'sendPhoto' | 'sendMediaGroup' | 'answerCallbackQuery' | 'answerPreCheckoutQuery' | 'answerInlineQuery' | 'editMessageReplyMarkup' | 'editMessageText' | 'editMessageCaption' | 'editMessageMedia' | 'deleteMessage' | 'setChatMenuButton' | 'getChatMember'>;

/** `customEmoji` (env CUSTOM_EMOJI=1): send pack emoji as custom_emoji entities / button icons. Needs the bot owner to have Telegram Premium; otherwise Telegram shows the Unicode fallback that stays in the text. */
export function grammyTelegram(api: ApiSubset, opts: { customEmoji?: boolean } = {}): TelegramPort {
  // idea 44: who may post the channel tree (the admins of the channel; the bot itself must be able to post)
  const chatAdminIds = async (chatId: number): Promise<number[] | null> => {
    try { return (await api.getChatAdministrators(chatId)).map((m) => m.user.id); } catch { return null; }
  };
  const botCanPost = async (chatId: number): Promise<boolean> => {
    try {
      const me = await api.getMe();
      const m = await api.getChatMember(chatId, me.id);
      return m.status === 'creator' || (m.status === 'administrator' && m.can_post_messages !== false);
    } catch { return false; }
  };
  const emoji = opts.customEmoji === true;
  // `style` is newer than grammY's types; cast, and retry without style/custom emoji if Telegram rejects the request.
  const sendRaw = async (chatId: number, text: string, buttons?: Button[][], opts?: { silent?: boolean }): Promise<number> => {
    const send = (rich: boolean) => {
      const entities = rich ? entitiesOf(text, emoji) : [];
      return api.sendMessage(chatId, text, {
        ...(opts?.silent ? { disable_notification: true } : {}),
        ...(entities.length ? { entities } : {}),
        ...(buttons ? { reply_markup: markup(buttons, rich, emoji) as InlineKeyboardMarkup } : {}),
      });
    };
    try {
      return (await send(true))?.message_id ?? 0;   // `?.`: the older test fakes of api.sendMessage answer nothing
    } catch (e) {
      if (e instanceof GrammyError && e.error_code === 400 && (hasRich(buttons, emoji) || entitiesOf(text, emoji).length > 0)) {
        try {
          return (await send(false))?.message_id ?? 0;
        } catch (e2) {
          mapError(e2);
        }
      }
      mapError(e);
    }
  };
  return {
    chatAdminIds,
    botCanPost,    async sendMessage(chatId, text, buttons, opts) { await sendRaw(chatId, text, buttons, opts); },
    sendMessageWithId: (chatId, text, buttons) => sendRaw(chatId, text, buttons),
    async isChatAdmin(chatId, userId) {
      try {
        const m = await api.getChatMember(chatId, userId);
        return m.status === 'creator' || m.status === 'administrator';
      } catch { return false; }
    },
    async sendAlbum(chatId, photos) {
      const media = photos.map((p) => ({ type: 'photo' as const, media: p.photo.startsWith('file:') ? new InputFile(p.photo.slice(5)) : p.photo, caption: p.caption }));
      const msgs = await api.sendMediaGroup(chatId, media).catch((e) => mapError(e));
      return msgs.map((m) => ('photo' in m ? m.photo.at(-1)?.file_id : undefined));
    },
    async sendPhoto(chatId, photo, caption, buttons) {
      const send = (rich: boolean) => {
        const entities = rich ? entitiesOf(caption, emoji) : [];
        return api.sendPhoto(chatId, photo.startsWith('file:') ? new InputFile(photo.slice(5)) : photo, {
          caption,
          ...(entities.length ? { caption_entities: entities } : {}),
          ...(buttons ? { reply_markup: markup(buttons, rich, emoji) as InlineKeyboardMarkup } : {}),
        });
      };
      try {
        return (await send(true)).photo?.at(-1)?.file_id;
      } catch (e) {
        if (e instanceof GrammyError && e.error_code === 400 && (hasRich(buttons, emoji) || entitiesOf(caption, emoji).length > 0)) {
          try {
            return (await send(false)).photo?.at(-1)?.file_id;
          } catch (e2) {
            mapError(e2);
          }
        }
        mapError(e);
      }
    },
    async sendAnimation(chatId, animation, caption, buttons) {
      const send = (rich: boolean) => {
        const entities = rich ? entitiesOf(caption, emoji) : [];
        return api.sendAnimation(chatId, animation.startsWith('file:') ? new InputFile(animation.slice(5)) : animation, {
          caption,
          ...(entities.length ? { caption_entities: entities } : {}),
          ...(buttons ? { reply_markup: markup(buttons, rich, emoji) as InlineKeyboardMarkup } : {}),
        });
      };
      try {
        return (await send(true)).animation?.file_id;
      } catch (e) {
        if (e instanceof GrammyError && e.error_code === 400 && (hasRich(buttons, emoji) || entitiesOf(caption, emoji).length > 0)) {
          try {
            return (await send(false)).animation?.file_id;
          } catch (e2) {
            mapError(e2);
          }
        }
        mapError(e);
      }
    },
    async answerCallbackQuery(id, text) {
      try {
        await api.answerCallbackQuery(id, text ? { text } : {});
      } catch (e) {
        // A stale/expired callback id is harmless.
        if (!(e instanceof GrammyError && e.error_code === 400)) throw e;
      }
    },
    async editButtons(chatId, messageId, buttons) {
      const edit = (rich: boolean) => api.editMessageReplyMarkup(chatId, messageId, { reply_markup: (buttons.length ? markup(buttons, rich, emoji) : { inline_keyboard: [] }) as InlineKeyboardMarkup });
      try {
        await edit(true);
      } catch (e) {
        if (e instanceof GrammyError && e.error_code === 400 && /not modified/i.test(e.description)) return;   // the same buttons again: nothing to do
        if (e instanceof GrammyError && e.error_code === 400 && hasRich(buttons, emoji)) {
          try { await edit(false); return; } catch (e2) { mapError(e2); }
        }
        mapError(e);
      }
    },
    async editMessage(chatId, messageId, text, buttons, media, opts) {
      // owner 2026-12-20: a heading line (the language list's "Tilni tanla") is bold
      const bold = opts?.boldFirstLine ? [{ type: 'bold' as const, offset: 0, length: text.split('\n')[0]!.length }] : [];
      const edit = (rich: boolean) => {
        const entities = [...bold, ...(rich ? entitiesOf(text, emoji) : [])];
        const reply_markup = markup(buttons, rich, emoji) as InlineKeyboardMarkup;
        return media
          ? api.editMessageCaption(chatId, messageId, { caption: text, ...(entities.length ? { caption_entities: entities } : {}), reply_markup })
          : api.editMessageText(chatId, messageId, text, { ...(entities.length ? { entities } : {}), reply_markup });
      };
      const notModified = (e: unknown) => e instanceof GrammyError && e.error_code === 400 && /not modified/i.test(e.description);
      try {
        await edit(true);
        return true;
      } catch (e) {
        if (notModified(e)) return true;   // the same content again (a repeated press): nothing to do
        if (!(e instanceof GrammyError && e.error_code === 400)) mapError(e);
        if (hasRich(buttons, emoji) || entitiesOf(text, emoji).length > 0) {
          try { await edit(false); return true; } catch (e2) { if (notModified(e2)) return true; if (!(e2 instanceof GrammyError && e2.error_code === 400)) mapError(e2); }
        }
        return false;   // 400: message too old, not found or not editable
      }
    },
    async editAnimation(chatId, messageId, animation, caption, buttons) {
      const edit = (rich: boolean) => {
        const entities = rich ? entitiesOf(caption, emoji) : [];
        return api.editMessageMedia(chatId, messageId, {
          type: 'animation', media: animation.startsWith('file:') ? new InputFile(animation.slice(5)) : animation,
          caption, ...(entities.length ? { caption_entities: entities } : {}),
        }, { reply_markup: markup(buttons, rich, emoji) as InlineKeyboardMarkup });
      };
      const fileOf = (m: unknown) => (typeof m === 'object' && m !== null && 'animation' in m ? (m as { animation?: { file_id?: string } }).animation?.file_id : undefined);
      try {
        return fileOf(await edit(true));
      } catch (e) {
        if (!(e instanceof GrammyError && e.error_code === 400)) mapError(e);
        if (hasRich(buttons, emoji) || entitiesOf(caption, emoji).length > 0) {
          try { return fileOf(await edit(false)); } catch (e2) { if (!(e2 instanceof GrammyError && e2.error_code === 400)) mapError(e2); }
        }
        return false;
      }
    },
    async deleteMessage(chatId, messageId) {
      try {
        await api.deleteMessage(chatId, messageId);
      } catch (e) {
        if (!(e instanceof GrammyError && e.error_code === 400)) mapError(e);   // already deleted / too old: harmless
      }
    },
    async sendUserPicker(chatId, text, buttonText, requestId) {
      try {
        await api.sendMessage(chatId, text, { reply_markup: { keyboard: [[{ text: buttonText, request_users: { request_id: requestId, user_is_bot: false, max_quantity: 1, request_name: true } }]], resize_keyboard: true, one_time_keyboard: true } });
      } catch (e) {
        mapError(e);
      }
    },
    async setMenuButton(chatId, text, url) {
      try {
        await api.setChatMenuButton({ chat_id: chatId, menu_button: { type: 'web_app', text, web_app: { url } } });
      } catch (e) {
        mapError(e);
      }
    },
    async answerPreCheckoutQuery(id, ok, errorMessage) {
      await (ok ? api.answerPreCheckoutQuery(id, true) : api.answerPreCheckoutQuery(id, false, { error_message: errorMessage ?? 'Error' }));
    },
    async answerInlineQuery(id, results: InlineResult[], cacheTime) {
      const build = (rich: boolean) => results.map((r) => r.photo ? {
        type: 'photo' as const,
        id: r.id,
        photo_file_id: r.photo.fileId,
        title: r.title,
        ...(r.photo.caption ? { caption: r.photo.caption } : {}),
        ...(r.buttons ? { reply_markup: markup(r.buttons, rich, emoji) } : {}),
      } : {
        type: 'article' as const,
        id: r.id,
        title: r.title,
        ...(r.description ? { description: r.description } : {}),
        input_message_content: { message_text: r.text, ...(rich && entitiesOf(r.text, emoji).length ? { entities: entitiesOf(r.text, emoji) } : {}) },
        ...(r.buttons ? { reply_markup: markup(r.buttons, rich, emoji) } : {}),
      });
      try {
        await api.answerInlineQuery(id, build(true) as never, { cache_time: cacheTime, is_personal: true });
      } catch (e) {
        if (e instanceof GrammyError && e.error_code === 400 && results.some((r) => hasRich(r.buttons, emoji) || entitiesOf(r.text, emoji).length > 0)) {
          await api.answerInlineQuery(id, build(false) as never, { cache_time: cacheTime, is_personal: true });
          return;
        }
        throw e;
      }
    },
  };
}

/** Bot API methods newer than grammY. The URL carries the token: never log it or include it in errors. Not used in tests. */
export async function rawCall(token: string, method: string, params: Record<string, unknown>, fetchImpl: Fetch = fetch): Promise<unknown> {
  if (isLoadTestParams(params)) return true;   // a synthetic load-test person: answered here, never sent
  const res = await fetchImpl(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => {
    throw new Error(`telegram ${method} request failed`);
  });
  const j = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: unknown; description?: string };
  if (!res.ok || j.ok !== true) throw new Error(`telegram ${method} refused (HTTP ${res.status})`);
  return j.result;
}

// ---- ARCHA.61: the chat card ----

const CardStateBody = z.object({ pro: z.boolean(), designs: z.array(z.string()), videoFree: z.boolean() });
const CardJobBody = z.object({ state: z.enum(['queued', 'running', 'done', 'failed', 'rejected']), text: z.string().nullable(), hasFile: z.boolean() });

/** The API's /internal/users/:id/card routes (HMAC). Errors the person can act on become values; a transport failure throws. */
export function httpCardApi(baseUrl: string, hmacKey: string, fetchImpl: Fetch = fetch): CardApi {
  const root = (uid: number) => `${baseUrl}/internal/users/${uid}/card`;
  const post = async (url: string, body: unknown, timeoutMs: number) => {
    const raw = JSON.stringify(body);
    const res = await fetchImpl(url, { method: 'POST', headers: signedHeaders(hmacKey, raw), body: raw, signal: AbortSignal.timeout(timeoutMs) });
    return { status: res.status, json: (await res.json().catch(() => ({}))) as { error?: string; jobId?: string; charged?: number; link?: string; stars?: number; ref?: string } };
  };
  return {
    async state(uid) { return CardStateBody.parse(await signedGet(fetchImpl, hmacKey, root(uid))); },
    async unlock(uid, design, lang) {
      const r = await post(`${root(uid)}/unlock`, { design, lang }, 8000);
      if (r.status === 200 && r.json.link && r.json.stars) return { ok: true, link: r.json.link, stars: r.json.stars };
      return { ok: false, error: r.status === 409 ? 'OWNED' : 'UNAVAILABLE' };
    },
    async uploadSelfie(uid, bytes) {
      const r = await post(`${root(uid)}/selfie`, { image: Buffer.from(bytes).toString('base64') }, 30_000);
      if (r.status === 201 && r.json.ref) return { ok: true, ref: r.json.ref };
      return { ok: false, error: r.json.error === 'FILE_TOO_LARGE' || r.status === 413 ? 'TOO_BIG' : r.status === 422 ? 'NOT_AN_IMAGE' : r.status === 429 ? 'RATE_LIMITED' : 'UNAVAILABLE' };
    },
    async startPortrait(uid, job): Promise<CardJobStart> {
      const r = await post(`${root(uid)}/portrait`, { style: job.style, ...(job.prompt ? { prompt: job.prompt } : {}), ref: job.ref, language: job.language, idempotencyKey: job.key }, 15000);
      if (r.status === 202 && r.json.jobId) return { ok: true, jobId: r.json.jobId, charged: r.json.charged ?? 0 };
      const e = r.json.error;
      return { ok: false, error: e === 'INSUFFICIENT_POINTS' ? e : e === 'TEXT_BLOCKED' ? e : e === 'RATE_LIMITED' ? e : 'UNAVAILABLE' };
    },
    async packInvoice(uid, pack, lang) {
      const r = await post(`${root(uid)}/pack-invoice`, { pack, lang }, 8000);
      if (r.status === 200 && r.json.link && r.json.stars) return { ok: true, link: r.json.link, stars: r.json.stars };
      return { ok: false, error: 'UNAVAILABLE' };
    },
    async unlockPoints(uid, key) {
      const r = await post(`${root(uid)}/unlock-points`, { key }, 8000);
      if (r.status === 200) return { ok: true };
      return { ok: false, error: r.json.error === 'INSUFFICIENT_POINTS' ? 'INSUFFICIENT_POINTS' : r.json.error === 'ALREADY_OWNED' ? 'OWNED' : 'UNAVAILABLE' };
    },
    async startJob(uid, job): Promise<CardJobStart> {
      const body = job.kind === 'card_wish' ? { kind: job.kind, params: job.params, idempotencyKey: job.key, free: job.free } : { kind: job.kind, params: job.params, idempotencyKey: job.key };
      const r = await post(`${root(uid)}/jobs`, body, 15000);
      if (r.status === 202 && r.json.jobId) return { ok: true, jobId: r.json.jobId, charged: r.json.charged ?? 0 };
      const e = r.json.error;
      return { ok: false, error: e === 'INSUFFICIENT_POINTS' ? e : e === 'DESIGN_LOCKED' ? e : e === 'TEXT_BLOCKED' ? e : e === 'RATE_LIMITED' ? e : 'UNAVAILABLE' };
    },
    async job(uid, jobId, o) {
      const q = new URLSearchParams({ ...(o.key ? { key: o.key } : {}), ...(o.lang ? { lang: o.lang } : {}) }).toString();
      return CardJobBody.parse(await signedGet(fetchImpl, hmacKey, `${root(uid)}/jobs/${encodeURIComponent(jobId)}${q ? `?${q}` : ''}`));
    },
    async file(uid, jobId) {
      const res = await fetchImpl(`${root(uid)}/jobs/${encodeURIComponent(jobId)}/file`, { headers: signedHeaders(hmacKey, ''), signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`internal call failed (HTTP ${res.status})`);
      return new Uint8Array(await res.arrayBuffer());
    },
  };
}

type CardApiSubset = Pick<Api, 'sendMessage' | 'editMessageText' | 'sendPhoto' | 'editMessageMedia' | 'editMessageReplyMarkup' | 'sendVideo' | 'deleteMessage' | 'sendMediaGroup' | 'getFile' | 'token'>;
const photoId = (m: { photo?: Array<{ file_id: string }> }): string => m.photo?.at(-1)?.file_id ?? '';

/** The card flow's Telegram calls. A rejected rich keyboard (colour, custom emoji) is retried plain, like everywhere else; "message not found" and "not modified" are answers, not errors. */
export function grammyCardTelegram(api: CardApiSubset, opts: { customEmoji?: boolean } = {}): CardTelegram {
  const emoji = opts.customEmoji === true;
  const rich = async <T>(buttons: Button[][] | undefined, text: string | undefined, call: (rich: boolean) => Promise<T>): Promise<T> => {
    try {
      return await call(true);
    } catch (e) {
      if (e instanceof GrammyError && e.error_code === 400 && (hasRich(buttons, emoji) || (text !== undefined && entitiesOf(text, emoji).length > 0))) {
        try { return await call(false); } catch (e2) { return mapError(e2); }
      }
      return mapError(e);
    }
  };
  const gone = (e: unknown) => e instanceof GrammyError && e.error_code === 400 && /not found|can't be edited|MESSAGE_ID_INVALID|message to edit/i.test(e.description);
  const kb = (buttons: Button[][] | undefined, r: boolean) => (buttons ? { reply_markup: markup(buttons, r, emoji) as InlineKeyboardMarkup } : {});
  // decision 82: the caption's end is a text link (its offsets are UTF-16, as Telegram counts them)
  const linked = (caption: string | undefined, link: CaptionLink | undefined) => (caption && link && caption.endsWith(link.text) ? { caption_entities: [{ type: 'text_link' as const, offset: caption.length - link.text.length, length: link.text.length, url: link.url }] } : {});
  return {
    async sendText(chatId, text, buttons) {
      const m = await rich(buttons, text, (r) => api.sendMessage(chatId, text, { ...(r && entitiesOf(text, emoji).length ? { entities: entitiesOf(text, emoji) } : {}), ...kb(buttons, r) }));
      return m.message_id;
    },
    async editText(chatId, messageId, text, buttons) {
      try {
        await rich(buttons, text, (r) => api.editMessageText(chatId, messageId, text, { ...(r && entitiesOf(text, emoji).length ? { entities: entitiesOf(text, emoji) } : {}), ...(buttons ? kb(buttons, r) : { reply_markup: { inline_keyboard: [] } }) }));
        return true;
      } catch (e) {
        if (e instanceof GrammyError && e.error_code === 400 && /not modified/i.test(e.description)) return true;
        if (gone(e)) return false;
        throw e;
      }
    },
    async sendPhoto(chatId, bytes, caption, buttons, link) {
      const m = await rich(buttons, caption, (r) => api.sendPhoto(chatId, new InputFile(bytes, 'card.png'), { ...(caption ? { caption } : {}), ...linked(caption, link), ...kb(buttons, r) }));
      return { messageId: m.message_id, fileId: photoId(m) };
    },
    async sendPhotoById(chatId, fileId, caption, buttons) {
      const m = await rich(buttons, caption, (r) => api.sendPhoto(chatId, fileId, { ...(caption ? { caption } : {}), ...kb(buttons, r) }));
      return m.message_id;
    },
    async editButtons(chatId, messageId, buttons) {
      try {
        await rich(buttons, undefined, (r) => api.editMessageReplyMarkup(chatId, messageId, kb(buttons, r)));
      } catch (e) {
        if (!(e instanceof GrammyError && e.error_code === 400 && /not modified/i.test(e.description))) throw e;
      }
    },
    async editPhoto(chatId, messageId, bytes, caption, buttons, link) {
      try {
        const m = await rich(buttons, caption, (r) => api.editMessageMedia(chatId, messageId, { type: 'photo', media: new InputFile(bytes, 'card.png'), ...(caption ? { caption } : {}), ...linked(caption, link) }, kb(buttons, r)));
        return { fileId: typeof m === 'object' ? photoId(m) : '' };
      } catch (e) {
        if (e instanceof GrammyError && e.error_code === 400 && /not modified/i.test(e.description)) return { fileId: '' };   // the same picture again: the old one stays
        if (gone(e)) return null;
        throw e;
      }
    },
    async sendVideo(chatId, bytes, caption, buttons, link) {
      const m = await rich(buttons, caption, (r) => api.sendVideo(chatId, new InputFile(bytes, 'card.mp4'), { ...(caption ? { caption } : {}), ...linked(caption, link), supports_streaming: true, width: 720, height: 1080, ...kb(buttons, r) }));
      return m.message_id;
    },
    async sendVideoKeep(chatId, bytes, caption, buttons, link) {
      const m = await rich(buttons, caption, (r) => api.sendVideo(chatId, new InputFile(bytes, 'card.mp4'), { ...(caption ? { caption } : {}), ...linked(caption, link), supports_streaming: true, width: 720, height: 1080, ...kb(buttons, r) }));
      return { messageId: m.message_id, fileId: m.video?.file_id ?? null };
    },
    async sendAlbum(chatId, items) {
      const ms = await api.sendMediaGroup(chatId, items.map((it, i) => ({ type: 'photo' as const, media: new InputFile(it.bytes, `portrait-${i}.jpg`), ...(it.caption ? { caption: it.caption } : {}) })));
      return ms.map((m) => m.message_id);
    },
    async downloadPhoto(fileId) {
      try {
        const f = await api.getFile(fileId);
        if (!f.file_path || (f.file_size ?? 0) > 5_000_000) return null;
        const res = await fetch(`https://api.telegram.org/file/bot${api.token}/${f.file_path}`, { signal: AbortSignal.timeout(30_000) });
        return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
      } catch (e) {
        if (e instanceof GrammyError && e.error_code === 403) return mapError(e);
        return null;
      }
    },
    async deleteMessage(chatId, messageId) {
      try { await api.deleteMessage(chatId, messageId); } catch (e) { if (!(e instanceof GrammyError && e.error_code === 400)) mapError(e); }   // already gone (or older than 48 h): nothing to do
    },
  };
}

/** Decision 81: the group game's doors of the API (questions, points). The reward call has no retries here: the game's sweeper repeats it, and the key makes a repeat harmless. */
export function httpGroupGame(baseUrl: string, hmacKey: string, fetchImpl: Fetch = fetch): GroupGameApi {
  const Q = z.object({ questions: z.array(z.object({ body: z.string(), options: z.array(z.string()).length(4), own: z.boolean() })) });
  return {
    async questions(lang, userIds) {
      const r = Q.parse(await signedPost(fetchImpl, hmacKey, `${baseUrl}/internal/group-game/questions`, { lang, userIds }, 8000));
      if (r.questions.length !== userIds.length) throw new Error('group game: wrong number of questions');
      return r.questions satisfies GameQuestion[];
    },
    async reward(gameId, userId, place) {
      return z.object({ status: z.enum(['paid', 'duplicate', 'refused']), hasAccount: z.boolean() }).parse(await signedPost(fetchImpl, hmacKey, `${baseUrl}/internal/group-game/reward`, { gameId, userId, place }, 8000));
    },
  };
}
