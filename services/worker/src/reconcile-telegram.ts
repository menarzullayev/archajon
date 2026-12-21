import { SEED_CHARGE_PREFIX } from '@archajon/shared';
import { alertOwner, resolveOwnerAlert } from './alerts.js';
import type { HandlerCtx } from './scheduler.js';

export interface TgTransaction { id: string; amount: number; date: number; direction: 'in' | 'out'; type: string }
export interface OurPayment { id: string; stars: number; status: string; createdAt: number }
export interface Comparison {
  ok: boolean;
  missingInLedger: string[]; missingInTelegram: string[]; amountMismatch: string[]; refundNotRecorded: string[]; refundNotConfirmed: string[];
}
const GRACE_SECONDS = 600;   // Telegram's list can lag behind a payment we just recorded

/** Pure comparison of what Telegram says it received with what the ledger recorded, inside one time window. */
export function compare(tg: TgTransaction[], ours: OurPayment[], nowSec: number, windowDays: number): Comparison {
  const from = nowSec - windowDays * 86400;
  const incoming = new Map(tg.filter((t) => t.direction === 'in' && t.type === 'invoice_payment' && t.date >= from).map((t) => [t.id, t]));
  const refunded = new Set(tg.filter((t) => t.direction === 'out' && t.type === 'invoice_payment').map((t) => t.id));
  // seeded load-test payments (charge id 'seed_...') never exist on Telegram: they are not compared
  const mine = new Map(ours.filter((p) => p.createdAt >= from && !p.id.startsWith(SEED_CHARGE_PREFIX)).map((p) => [p.id, p]));
  const r: Comparison = { ok: true, missingInLedger: [], missingInTelegram: [], amountMismatch: [], refundNotRecorded: [], refundNotConfirmed: [] };
  for (const [id, t] of incoming) {
    const p = mine.get(id);
    if (!p) r.missingInLedger.push(id);   // Telegram took the Stars, nothing was delivered: the worst case
    else {
      if (p.stars !== t.amount) r.amountMismatch.push(id);
      if (refunded.has(id) && p.status !== 'refunded') r.refundNotRecorded.push(id);
    }
  }
  for (const [id, p] of mine) {
    if (!incoming.has(id) && nowSec - p.createdAt > GRACE_SECONDS) r.missingInTelegram.push(id);
    if (p.status === 'refunded' && !refunded.has(id) && incoming.has(id)) r.refundNotConfirmed.push(id);
  }
  r.ok = Object.values(r).every((v) => v === true || (Array.isArray(v) && v.length === 0));
  return r;
}

const PAGE = 100;
const MAX_PAGES = 50;

/** All Star transactions of the bot (getStarTransactions pages; the token only ever sits inside the request URL). */
export async function fetchStarTransactions(token: string, f: typeof fetch): Promise<{ list: TgTransaction[]; complete: boolean }> {
  const list: TgTransaction[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await f(`https://api.telegram.org/bot${token}/getStarTransactions?offset=${page * PAGE}&limit=${PAGE}`, { signal: AbortSignal.timeout(15_000) })
      .catch(() => { throw new Error('telegram request failed'); });
    const j = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: { transactions?: { id: string; amount: number; date: number; source?: { type?: string; transaction_type?: string }; receiver?: { type?: string; transaction_type?: string } }[] } };
    if (!res.ok || !j.ok) throw new Error(`getStarTransactions failed (HTTP ${res.status})`);
    const txs = j.result?.transactions ?? [];
    for (const t of txs) {
      const p = t.source ?? t.receiver;
      if (p?.type !== 'user') continue;   // withdrawals, Fragment, ads... are not payments from our users
      list.push({ id: t.id, amount: t.amount, date: t.date, direction: t.source ? 'in' : 'out', type: p.transaction_type ?? '' });
    }
    if (txs.length < PAGE) return { list, complete: true };
  }
  return { list, complete: false };
}

/** Daily: compare Telegram's view of the last days with ours, journal the result, tell the owner on any difference. */
export async function reconcileTelegram(c: HandlerCtx, windowDays = 3): Promise<Comparison> {
  if (!c.botToken) throw new Error('BOT_TOKEN is not configured: cannot read Telegram Star transactions');
  const { list, complete } = await fetchStarTransactions(c.botToken, c.fetch ?? fetch);
  const rows = await c.port.query('ledger', `select telegram_charge_id as id, stars, status, extract(epoch from created_at)::bigint as created
                                             from ledger.stars_payments where created_at > now() - make_interval(days => $1)`, [windowDays + 1]);
  const ours = rows.map((r) => ({ id: String(r['id']), stars: Number(r['stars']), status: String(r['status']), createdAt: Number(r['created']) }));
  const result = compare(list, ours, Math.floor(Date.now() / 1000), windowDays);
  const cap = (a: string[]) => a.slice(0, 50);
  await c.port.query('ledger', 'select ledger.record_reconciliation($1, $2, $3::text::jsonb)', ['telegram_vs_ledger', result.ok && complete, JSON.stringify({
    windowDays, telegramTransactions: list.length, complete, missingInLedger: cap(result.missingInLedger), missingInTelegram: cap(result.missingInTelegram),
    amountMismatch: cap(result.amountMismatch), refundNotRecorded: cap(result.refundNotRecorded), refundNotConfirmed: cap(result.refundNotConfirmed),
  })]);
  if (!result.ok) {
    const parts = [['paid on Telegram but not in the ledger', result.missingInLedger], ['in the ledger but not on Telegram', result.missingInTelegram], ['amount differs', result.amountMismatch],
      ['refunded on Telegram, not recorded', result.refundNotRecorded], ['refunded here, not on Telegram', result.refundNotConfirmed]].filter(([, a]) => (a as string[]).length > 0).map(([n, a]) => `${(a as string[]).length} ${n}`);
    await alertOwner(c, 'telegram_vs_ledger', `Stars to'lovlari bilan farq topildi (oxirgi ${windowDays} kun)`, { severity: 'critical', service: 'ledger', detail: `${parts.join('; ')} · ledger.reconciliation_runs` });
  } else {
    await resolveOwnerAlert(c, 'telegram_vs_ledger');
  }
  return result;
}
