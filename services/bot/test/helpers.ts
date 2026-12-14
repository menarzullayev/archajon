import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { inject } from 'vitest';
import { createApp } from '../src/app.js';
import { createBot } from '../src/bot.js';
import { signedHeaders } from '../src/hmac.js';
import type { SupportPort } from '../src/support.js';
import {
  BlockedError, type ApiPort, type Button, type InlineResult, type LedgerPort, type PaidInput, type PreCheckoutInput,
  type PreCheckoutResult, type TelegramPort, type TreeSummary,
} from '../src/ports.js';

export const BASE = 'https://example.test';
export const HMAC_KEY = 'k'.repeat(40);
export const WEBHOOK_SECRET = 'whsecret-0123456789';
export const PATH_SECRET = 'pathsecret-0123456789';
export const USERNAME = 'archajon_test_bot';

export interface Sent { chatId: number; text: string; buttons?: Button[][] | undefined }

export class FakeTelegram implements TelegramPort {
  sent: Sent[] = [];
  callbacks: { id: string; text?: string | undefined }[] = [];
  preCheckout: { id: string; ok: boolean; error?: string | undefined }[] = [];
  inline: { id: string; results: InlineResult[]; cacheTime: number }[] = [];
  blocked = new Set<number>();
  async sendMessage(chatId: number, text: string, buttons?: Button[][]) {
    if (this.blocked.has(chatId)) throw new BlockedError();
    this.sent.push({ chatId, text, buttons });
  }
  async answerCallbackQuery(id: string, text?: string) { this.callbacks.push({ id, text }); }
  async answerPreCheckoutQuery(id: string, ok: boolean, error?: string) { this.preCheckout.push({ id, ok, error }); }
  async answerInlineQuery(id: string, results: InlineResult[], cacheTime: number) { this.inline.push({ id, results, cacheTime }); }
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
  trees = new Map<number, TreeSummary>();
  byId = new Map<string, TreeSummary & { ownerId: number }>();
  fail = false;
  async getTreeByOwner(userId: number) { if (this.fail) throw new Error('api down'); return this.trees.get(userId) ?? null; }
  async getTree(id: string) { if (this.fail) throw new Error('api down'); return this.byId.get(id) ?? null; }
  members: { chatId: number; userId: number; title: string | undefined; present: boolean }[] = [];
  async confirmMember(chatId: number, userId: number, title: string | undefined, present: boolean) { if (this.fail) throw new Error('api down'); this.members.push({ chatId, userId, title, present }); }
}

export function connect() {
  return postgres(inject('botUrl'), { max: 40, onnotice: () => {} });
}

export function setup(o: { support?: SupportPort; ledger?: LedgerPort; payRetryDelaysMs?: number[] } = {}) {
  const sql = connect();
  const tg = new FakeTelegram();
  const ledger = (o.ledger ?? new FakeLedger()) as FakeLedger;
  const api = new FakeApi();
  const bot = createBot({ token: '123:test-token', username: USERNAME, baseUrl: BASE, ledger, api, tg, payRetryDelaysMs: o.payRetryDelaysMs ?? [0, 0], ...(o.support ? { support: o.support } : {}) });
  const app = createApp({ sql, bot, tg, hmacKey: HMAC_KEY, webhookSecret: WEBHOOK_SECRET, webhookPathSecret: PATH_SECRET });
  const post = (body: unknown, opts: { path?: string; secret?: string | null } = {}) =>
    app.request(`/tg/${opts.path ?? PATH_SECRET}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(opts.secret === null ? {} : { 'x-telegram-bot-api-secret-token': opts.secret ?? WEBHOOK_SECRET }) },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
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
  return { sql, tg, ledger, api, bot, app, post, deliver, notify };
}

let nextId = Math.floor(Math.random() * 1e9);
export const uid = () => ++nextId;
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
