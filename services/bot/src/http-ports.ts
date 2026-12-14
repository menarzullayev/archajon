import { GrammyError, type Api } from 'grammy';
import type { InlineKeyboardMarkup } from 'grammy/types';
import { z } from 'zod';
import { signedHeaders } from './hmac.js';
import {
  BlockedError, type ApiPort, type Button, type InlineResult, type LedgerPort, type PaidInput, type PreCheckoutInput,
  type PreCheckoutResult, type TelegramPort, type TreeSummary,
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
      const j = z.object({ duplicate: z.boolean() }).parse(await signedPost(fetchImpl, hmacKey, `${baseUrl}/v1/stars/paid`, i, 15000));
      return { duplicate: j.duplicate };
    },
  };
}

async function signedGet(fetchImpl: Fetch, key: string, url: string): Promise<unknown | null> {
  const res = await fetchImpl(url, { headers: signedHeaders(key, ''), signal: AbortSignal.timeout(3000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`internal call failed (HTTP ${res.status})`);
  return res.json();
}

const Tree = z.object({ treeId: z.string().uuid(), title: z.string().nullable(), guessCount: z.number().int().min(0), ownerId: z.number().int() });

export function httpApi(baseUrl: string, hmacKey: string, fetchImpl: Fetch = fetch): ApiPort {
  return {
    async getTreeByOwner(userId): Promise<TreeSummary | null> {
      const j = await signedGet(fetchImpl, hmacKey, `${baseUrl}/internal/users/${userId}/tree`);
      return j === null ? null : Tree.parse(j);
    },
    async getTree(treeId) {
      const j = await signedGet(fetchImpl, hmacKey, `${baseUrl}/internal/trees/${encodeURIComponent(treeId)}`);
      return j === null ? null : Tree.parse(j);
    },
    async confirmMember(chatId, userId, title, present) {
      z.object({ ok: z.literal(true) }).parse(await signedPost(fetchImpl, hmacKey, `${baseUrl}/internal/groups/${chatId}/members`, { userId, ...(title ? { title: title.slice(0, 100) } : {}), present }, 3000));
    },
  };
}

function markup(rows: Button[][], withStyle: boolean) {
  return {
    inline_keyboard: rows.map((row) => row.map((b) => ({
      text: b.text,
      ...('url' in b ? { url: b.url } : 'webApp' in b ? { web_app: { url: b.webApp } } : 'callbackData' in b ? { callback_data: b.callbackData } : { switch_inline_query: b.switchInline }),
      ...(withStyle && b.style ? { style: b.style } : {}),
    }))),
  };
}
const hasStyle = (rows: Button[][]) => rows.some((r) => r.some((b) => b.style));

/** 403 means the user blocked the bot or deactivated. */
function mapError(e: unknown): never {
  if (e instanceof GrammyError && e.error_code === 403) throw new BlockedError();
  throw e;
}

type ApiSubset = Pick<Api, 'sendMessage' | 'answerCallbackQuery' | 'answerPreCheckoutQuery' | 'answerInlineQuery'>;

export function grammyTelegram(api: ApiSubset): TelegramPort {
  // `style` is newer than grammY's types; cast, and retry without it if Telegram rejects the markup.
  return {
    async sendMessage(chatId, text, buttons) {
      const send = (withStyle: boolean) =>
        api.sendMessage(chatId, text, buttons ? { reply_markup: markup(buttons, withStyle) as InlineKeyboardMarkup } : {});
      try {
        await send(true);
      } catch (e) {
        if (e instanceof GrammyError && e.error_code === 400 && buttons && hasStyle(buttons)) {
          try {
            await send(false);
            return;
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
    async answerPreCheckoutQuery(id, ok, errorMessage) {
      await (ok ? api.answerPreCheckoutQuery(id, true) : api.answerPreCheckoutQuery(id, false, { error_message: errorMessage ?? 'Error' }));
    },
    async answerInlineQuery(id, results: InlineResult[], cacheTime) {
      const build = (withStyle: boolean) => results.map((r) => ({
        type: 'article' as const,
        id: r.id,
        title: r.title,
        ...(r.description ? { description: r.description } : {}),
        input_message_content: { message_text: r.text },
        ...(r.buttons ? { reply_markup: markup(r.buttons, withStyle) } : {}),
      }));
      try {
        await api.answerInlineQuery(id, build(true) as never, { cache_time: cacheTime, is_personal: true });
      } catch (e) {
        if (e instanceof GrammyError && e.error_code === 400 && results.some((r) => r.buttons && hasStyle(r.buttons))) {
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
