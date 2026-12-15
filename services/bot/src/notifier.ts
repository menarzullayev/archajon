import type { Sql } from 'postgres';
import { links } from '@archajon/shared';
import { pickLang, t, type Lang } from './i18n.js';
import { BlockedError, type Button, type TelegramPort } from './ports.js';

export interface QueuedNotification { id: number; userId: number; kind: string; payload: Record<string, unknown> }
export interface NotificationsPort {
  claim(n: number): Promise<QueuedNotification[]>;
  finish(id: number, status: 'sent' | 'blocked' | 'failed' | 'cancelled', error?: string): Promise<void>;
}

/** The bot reaches core.notifications only through two definer functions (it has no table access). */
export function pgNotifications(sql: Sql): NotificationsPort {
  return {
    async claim(n) {
      const rows = await sql<{ id: string; user_id: string; kind: string; payload: Record<string, unknown> }[]>`select id, user_id, kind, payload from core.notification_claim(${n})`;
      return rows.map((r) => ({ id: Number(r.id), userId: Number(r.user_id), kind: r.kind, payload: r.payload }));
    },
    async finish(id, status, error) { await sql`select core.notification_finish(${id}, ${status}, ${error ?? null})`; },
  };
}

/** Text and buttons for one notification, in the language stored with it. Unknown kinds render nothing and are dropped. */
export function render(n: QueuedNotification, baseUrl: string): { text: string; buttons?: Button[][] } | null {
  const l: Lang = pickLang(String(n.payload['lang'] ?? 'uz'));
  const open = (text: string, param?: string): Button[][] => [[{ text, webApp: links.miniApp(baseUrl) + (param ? `?startapp=${param}` : ''), style: 'primary' }]];
  const p = n.payload;
  switch (n.kind) {
    case 'moderation_action': {
      const relief = p['kind'] === 'unban' || p['kind'] === 'restore';
      return relief ? { text: t(l, 'nModRelief') } : { text: t(l, 'nModRestrict'), buttons: open(t(l, 'btnDecision'), `decision_${Number(p['actionId'])}`) };
    }
    case 'moderation_appeal': return { text: t(l, p['accepted'] === true ? 'nAppealAccepted' : 'nAppealRejected') };
    case 'export_ready': return { text: t(l, 'nExportReady'), buttons: open(t(l, 'btnYourData'), 'export') };
    case 'refund_rejected': return { text: t(l, 'nRefundRejected') };
    case 'payment_refunded': return { text: t(l, 'nPaymentRefunded') };
    case 'export_failed': return { text: t(l, 'nExportFailed') };
    case 'gift_received': return { text: t(l, 'nGiftReceived'), buttons: open(t(l, 'btnOpen')) };
    case 'guess_received': return { text: t(l, 'nGuessReceived'), buttons: open(t(l, 'btnOpen')) };
    case 'broadcast': return { text: String(p['text'] ?? '').slice(0, 3500), buttons: open(t(l, 'btnOpen')) };   // the owner's message, queued like any other notification
    case 'admin_alert': return { text: p['code'] === 'limit_hit' ? t(l, 'nAdminLimit').replace('{action}', String(p['action'] ?? '')).replace('{actor}', String(p['actor'] ?? '')).replace('{limit}', String(p['limit'] ?? '')) : String(p['code'] ?? '') };
    case 'job_done': return { text: t(l, p['ok'] === false ? 'nJobFailed' : 'nJobDone'), buttons: open(t(l, 'btnOpen')) };
    default: return null;
  }
}

/** Kinds that are NOT transactional (core.enqueue_notification): /stop silences them. Moderation, export and payment messages always arrive. */
export const VALUE_KINDS: readonly string[] = ['guess_received', 'gift_received', 'job_done', 'broadcast'];

export function createNotifier(o: { store: NotificationsPort; tg: TelegramPort; baseUrl: string; log?: (m: string) => void; batch?: number; /** true when the person pressed /stop (checked at send time, so a /stop after queueing still counts) */ isOff?: (userId: number) => Promise<boolean> }) {
  const log = o.log ?? (() => {});
  /** Sends everything that is due; returns how many were sent. A user who blocked the bot is marked, not retried. */
  async function drain(): Promise<number> {
    let sent = 0;
    for (const n of await o.store.claim(o.batch ?? 20)) {
      try {
        const r = render(n, o.baseUrl);
        if (!r) { await o.store.finish(n.id, 'failed', `unknown kind ${n.kind}`); continue; }
        if (o.isOff && VALUE_KINDS.includes(n.kind) && await o.isOff(n.userId)) { await o.store.finish(n.id, 'cancelled', 'user pressed /stop'); continue; }
        await o.tg.sendMessage(n.userId, r.text, r.buttons);
        await o.store.finish(n.id, 'sent');
        sent++;
      } catch (e) {
        if (e instanceof BlockedError) { await o.store.finish(n.id, 'blocked', 'bot blocked by the user').catch(() => {}); continue; }
        // class name only: messages from fetch/grammY can embed the bot token URL
        log(`notification ${n.id} not sent (${e instanceof Error ? e.name : 'error'})`);
        await o.store.finish(n.id, 'failed', e instanceof Error ? e.name : 'error').catch(() => {});
      }
    }
    return sent;
  }
  let timer: ReturnType<typeof setInterval> | undefined; let busy = false;
  return {
    drain,
    start(everyMs = 3000) {
      const go = () => { if (busy) return; busy = true; drain().catch((e) => log(`notifier pass failed (${e instanceof Error ? e.name : 'error'})`)).finally(() => { busy = false; }); };
      go(); timer = setInterval(go, everyMs);
    },
    stop() { if (timer) clearInterval(timer); },
  };
}
