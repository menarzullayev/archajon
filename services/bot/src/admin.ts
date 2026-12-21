import type { Bot, Context } from 'grammy';
import type { Sql } from 'postgres';
import { PRICES_VERSION } from '@archajon/shared';
import { AdminCallError, type AdminPort, type AdminResult } from './admin-port.js';
import { t, type Key, type Lang } from './i18n.js';
import { paginate, pagerRow } from './pager.js';
import type { Button } from './ports.js';

/** ARCHA.30 A2: the owner's tools in the bot. Everything that matters (role, matrix, reason, confirmation, limits, audit) is decided by the API; this file is only the keyboard. */
export interface AdminDeps {
  ownerId: number;
  admin: AdminPort;
  send: (chatId: number, text: string, buttons?: Button[][]) => Promise<void>;
  answer: (callbackId: string, text?: string) => Promise<void>;
  langOf: (ctx: Context) => Lang;
  /** decision 55a: the button an owner message without buttons of its own gets (absent: none, as in older tests) */
  footer?: (ctx: Context) => Button;
  /** rewrites the message a button was pressed on (a page button of the support list); false = it cannot be edited */
  edit?: (ctx: Context, text: string, buttons: Button[][]) => Promise<boolean>;
}

const BUTTON_REASON = 'owner decision via bot';
const MAX_ITEMS = 5;
/** W1-6: the owner's chat never shows the full payment id (first 8 + last 4); the whole value stays in the admin panel. */
export const shortRef = (id: string): string => (id.length > 12 ? `${id.slice(0, 8)}…${id.slice(-4)}` : `…${id.slice(-4)}`);
export const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_m, k: string) => String(v[k] ?? ''));
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
/** Decision 55a: an owner message with no buttons of its own gets one ("open the Mini App"). */
export const withFooter = (buttons: Button[][] | undefined, footer: Button): Button[][] => (buttons && buttons.length ? buttons : [[footer]]);
export const kv = (o: unknown): string => (o && typeof o === 'object' ? Object.entries(o as Record<string, unknown>).map(([k, v]) => `${k}: ${clip(typeof v === 'string' ? v : JSON.stringify(v), 200)}`).join('\n') : String(o));
const REF = /^(?:@([A-Za-z0-9_]{3,32})|(\d{1,16}))$/;

/** The owner's decision buttons, by language only: the commands, the pushes below and the admin's /demo (decision 49) build them the same way. */
export const adminButtons = {
  refund: (l: Lang, id: number): Button[][] => [[{ text: t(l, 'btnAdminApprove'), callbackData: `adm:ra:${id}` }, { text: t(l, 'btnAdminReject'), callbackData: `adm:rr:${id}` }]],
  flag: (l: Lang, id: number): Button[][] => [[{ text: t(l, 'btnAdminFlagYes'), callbackData: `adm:fc:${id}` }, { text: t(l, 'btnAdminFlagNo'), callbackData: `adm:fd:${id}` }]],
  report: (l: Lang, id: number): Button[][] => [[{ text: t(l, 'btnAdminFixed'), callbackData: `adm:cf:${id}` }, { text: t(l, 'btnAdminDismiss'), callbackData: `adm:cd:${id}` }]],
  appeal: (l: Lang, id: number): Button[][] => [[{ text: t(l, 'btnAdminApprove'), callbackData: `adm:aa:${id}` }, { text: t(l, 'btnAdminReject'), callbackData: `adm:ar:${id}` }]],
  confirm: (l: Lang, token: string): Button[][] => [[{ text: t(l, 'btnAdminOk'), callbackData: `adm:ok:${token}`, style: 'primary' }, { text: t(l, 'btnAdminNo'), callbackData: `adm:no:${token}` }]],
  show: (l: Lang, id: number): Button[][] => [[{ text: t(l, 'btnAdminShow'), callbackData: `adm:us:${id}` }]],
};

export function registerAdminCommands(bot: Bot, d: AdminDeps): void {
  const isOwner = (ctx: Context) => ctx.chat?.type === 'private' && ctx.from?.id === d.ownerId;
  const say = (ctx: Context, text: string, buttons?: Button[][]) => d.send(ctx.chat!.id, clip(text, 3900), d.footer ? withFooter(buttons, d.footer(ctx)) : buttons);
  const L = (ctx: Context) => d.langOf(ctx);
  const tx = (ctx: Context, key: Key, v: Record<string, string | number> = {}) => fill(t(L(ctx), key), v);
  const fail = (ctx: Context, e: unknown) => say(ctx, tx(ctx, 'adminFailed', { code: e instanceof AdminCallError ? e.code : 'UNAVAILABLE' }));
  const usage = (ctx: Context, u: string) => say(ctx, tx(ctx, 'adminUsage', { usage: u }));

  /** low-risk read */
  async function read(ctx: Context, name: string, input: Record<string, unknown> = {}) {
    const r = await d.admin.call({ name, input });
    if (r.status !== 'done') throw new AdminCallError(502, 'UNAVAILABLE');
    return r.result as any;
  }
  /** medium/high: ask the API to prepare, show what will happen, and wait for the button (the second step is the API's own token) */
  async function propose(ctx: Context, name: string, input: Record<string, unknown>, reason: string) {
    try {
      const r = await d.admin.call({ name, input, reason, prepare: true });
      if (r.status === 'pending') {
        return say(ctx, tx(ctx, 'adminConfirm', { risk: r.risk, action: r.action, preview: kv(r.preview) }), adminButtons.confirm(L(ctx), r.token));
      }
      return say(ctx, done(ctx, name, r));
    } catch (e) { return fail(ctx, e); }
  }
  const done = (ctx: Context, name: string, r: AdminResult) => `${tx(ctx, 'adminDone', { action: name })}${r.status === 'done' && r.result && typeof r.result === 'object' ? `\n${kv(r.result)}` : ''}`;
  /** a "@name" is looked up (low risk, masked) and must match exactly one person */
  async function resolveUser(ctx: Context, ref: string | undefined): Promise<number | null> {
    const m = ref ? REF.exec(ref) : null;
    if (!m) return null;
    if (m[2]) return Number(m[2]);
    const r = await read(ctx, 'users.search', { q: m[1] });
    return r.users.length === 1 ? (r.users[0].id as number) : null;
  }
  const args = (ctx: Context) => String(ctx.match ?? '').trim().split(/\s+/).filter(Boolean);
  const rest = (ctx: Context, skip: number) => String(ctx.match ?? '').trim().split(/\s+/).slice(skip).join(' ');

  const admins = (names: string[], fn: (ctx: Context) => Promise<unknown>) =>
    bot.command(names, async (ctx, next) => {
      if (!isOwner(ctx)) return next();   // anybody else gets the ordinary "unknown command" answer: the tools do not announce themselves
      try { await fn(ctx); } catch (e) { await fail(ctx, e); }
    });

  admins(['admin'], (ctx) => say(ctx, tx(ctx, 'adminMenu')));

  const showRefunds = async (ctx: Context) => {
    const { requests } = await read(ctx, 'finance.refunds_list', { status: 'requested' });
    if (requests.length === 0) return say(ctx, tx(ctx, 'adminNone'));
    for (const r of requests.slice(0, MAX_ITEMS)) await say(ctx, tx(ctx, 'adminPushRefund', { id: r.id, user: r.userId, charge: shortRef(r.telegramChargeId), reason: r.reason ?? '' }), refundButtons(ctx, r.id));
  };
  const refundButtons = (ctx: Context, id: number): Button[][] => adminButtons.refund(L(ctx), id);
  admins(['refunds'], showRefunds);

  const showFlags = async (ctx: Context) => {
    const { flags } = await read(ctx, 'finance.flags_list', { status: 'open' });
    if (flags.length === 0) return say(ctx, tx(ctx, 'adminNone'));
    for (const f of flags.slice(0, MAX_ITEMS)) await say(ctx, tx(ctx, 'adminPushFlag', { id: f.id, kind: f.kind, score: f.score, user: f.userId }), flagButtons(ctx, f.id));
  };
  const flagButtons = (ctx: Context, id: number): Button[][] => adminButtons.flag(L(ctx), id);
  admins(['flags'], showFlags);

  admins(['user'], async (ctx) => {
    const id = await resolveUser(ctx, args(ctx)[0]);
    if (!id) return usage(ctx, '/user <id|@username>');
    const card = await read(ctx, 'users.card', { userId: id });
    return say(ctx, kv(card), adminButtons.show(L(ctx), id));
  });
  admins(['ban'], async (ctx) => {
    const [ref, hours] = args(ctx); const reason = rest(ctx, 2);
    const id = await resolveUser(ctx, ref);
    const h = hours === 'perm' ? null : /^\d{1,5}$/.test(hours ?? '') ? Number(hours) : undefined;
    if (!id || h === undefined || reason.length < 3) return usage(ctx, '/ban <id|@username> <hours|perm> <reason>');
    return propose(ctx, 'users.ban', { userId: id, hours: h }, reason);
  });
  admins(['unban'], async (ctx) => {
    const id = await resolveUser(ctx, args(ctx)[0]); const reason = rest(ctx, 1);
    if (!id || reason.length < 3) return usage(ctx, '/unban <id|@username> <reason>');
    return propose(ctx, 'users.unban', { userId: id }, reason);
  });

  const showReports = async (ctx: Context) => {
    const { reports } = await read(ctx, 'content.reports_list', { status: 'new' });
    if (reports.length === 0) await say(ctx, tx(ctx, 'adminNone'));
    for (const r of reports.slice(0, MAX_ITEMS)) {
      await say(ctx, tx(ctx, 'adminPushReport', { id: r.id, kind: r.targetKind, target: r.questionId ?? r.textKey ?? r.jobId ?? '', reason: r.reason }), reportButtons(ctx, r.id));
    }
  };
  const reportButtons = (ctx: Context, id: number): Button[][] => adminButtons.report(L(ctx), id);
  admins(['reports'], showReports);

  admins(['appeals'], async (ctx) => {
    const { appeals } = await read(ctx, 'moderation.appeals_list', { status: 'open' });
    if (appeals.length === 0) return say(ctx, tx(ctx, 'adminNone'));
    for (const a of appeals.slice(0, MAX_ITEMS)) {
      await say(ctx, `#${a.id} ${a.actionKind}: ${a.actionReason}\n${a.body}`, adminButtons.appeal(L(ctx), a.id));
    }
  });

  /** The open tickets, 10 a page with "◀ Oldingi · 2/5 · Keyingi ▶" (decision 55c); a page button rewrites the list in place. */
  const supportPage = async (ctx: Context, page: number, edit: boolean) => {
    const { tickets } = await read(ctx, 'support.tickets_list', { status: 'open' });
    if (tickets.length === 0) return say(ctx, tx(ctx, 'adminNone'));
    const p = paginate(tickets as unknown[], page);
    const text = clip(p.items.map((k: any) => `#${k.id} ${k.topic} user ${k.userId} (${k.messages}) ${k.chargeId ?? ''}`.trim()).join('\n'), 3900);
    const nav = pagerRow(L(ctx), p.page, p.pages, (n) => `adm:sp:${n}`);
    const buttons: Button[][] = [...(nav.length ? [nav] : []), ...(d.footer ? [[d.footer(ctx)]] : [])];
    if (edit && d.edit && (await d.edit(ctx, text, buttons))) return;
    return d.send(ctx.chat!.id, text, buttons.length ? buttons : undefined);
  };
  admins(['support'], async (ctx) => {
    const [id] = args(ctx);
    if (!id) return supportPage(ctx, 0, false);
    if (!/^\d{1,10}$/.test(id)) return usage(ctx, '/support [ticketId]');
    // reading the text is a "show": the API demands a reason and writes the view log before the text leaves
    const r = await d.admin.call({ name: 'support.ticket_show', input: { ticketId: Number(id) }, reason: 'owner reading via bot' });
    const tk = (r as { result: any }).result;
    return say(ctx, `#${tk.id} ${tk.topic} user ${tk.userId}\n` + tk.thread.map((m: any) => `${m.author === 'staff' ? '→' : '←'} ${m.body}`).join('\n'));
  });
  admins(['reply'], async (ctx) => {
    const id = args(ctx)[0]; const text = rest(ctx, 1);
    if (!/^\d{1,10}$/.test(id ?? '') || !text) return usage(ctx, '/reply <ticketId> <text>');
    return propose(ctx, 'support.reply', { ticketId: Number(id), text }, 'owner reply via bot');
  });
  admins(['charge'], async (ctx) => {
    const [id, charge] = args(ctx);
    if (!/^\d{1,10}$/.test(id ?? '') || !charge) return usage(ctx, '/charge <ticketId> <chargeId>');
    return propose(ctx, 'support.link_charge', { ticketId: Number(id), chargeId: charge }, 'owner linked the charge via bot');
  });

  admins(['stats'], async (ctx) => {
    const s = await read(ctx, 'extras.owner_stats', { days: 7 });
    const f = (s.funnel as { name: string; events: number; people: number }[]).map((x) => `${x.name}: ${x.events} (${x.people})`).join('\n');
    return say(ctx, `${kv(s.live)}\n${f}`);
  });

  for (const [cmd, on] of [['flags_on', true], ['flags_off', false]] as const) {
    admins([cmd], async (ctx) => {
      const key = args(ctx)[0]; const reason = rest(ctx, 1);
      if (!key || reason.length < 3) return usage(ctx, `/${cmd} <key> <reason>`);
      return propose(ctx, 'system.flag_set', { key, enabled: on }, reason);
    });
  }

  admins(['promo'], async (ctx) => {
    const [sub, code, pts, max, days] = args(ctx);
    if (!sub) { const { promos } = await read(ctx, 'extras.promo_list'); return say(ctx, promos.length === 0 ? tx(ctx, 'adminNone') : promos.map((p: any) => `${p.code} +${p.rewardPoints} ${p.used}/${p.maxUses ?? '∞'} ${p.active ? '' : '(off)'}`).join('\n')); }
    if (sub === 'new' && /^[A-Z0-9_-]{4,32}$/.test(code ?? '') && /^\d{1,3}$/.test(pts ?? '')) {
      return propose(ctx, 'extras.promo_create', { code, rewardPoints: Number(pts), maxUses: /^\d+$/.test(max ?? '') ? Number(max) : null, validDays: /^\d+$/.test(days ?? '') ? Number(days) : null }, 'owner created a promo code via bot');
    }
    if (sub === 'off' && /^[A-Z0-9_-]{4,32}$/.test(code ?? '')) return propose(ctx, 'extras.promo_deactivate', { code }, 'owner switched a promo code off via bot');
    return usage(ctx, '/promo | /promo new <CODE> <points> [maxUses] [days] | /promo off <CODE>');
  });
  admins(['broadcast'], async (ctx) => {
    const text = String(ctx.match ?? '').trim();
    if (!text) return usage(ctx, '/broadcast <text>');
    return propose(ctx, 'extras.broadcast', { text }, 'owner broadcast via bot');
  });
  admins(['adjust'], async (ctx) => {
    const [ref, amount] = args(ctx); const reason = rest(ctx, 2);
    const id = await resolveUser(ctx, ref);
    if (!id || !/^-?\d{1,3}$/.test(amount ?? '') || Number(amount) === 0 || reason.length < 3) return usage(ctx, '/adjust <id> <±points> <reason>');
    return propose(ctx, 'finance.points_adjust', { userId: id, amount: Number(amount) }, reason);
  });
  admins(['prices'], (ctx) => propose(ctx, 'extras.prices_apply', { pricesVersion: PRICES_VERSION }, 'owner applied the released price list via bot'));
  admins(['system'], async (ctx) => {
    const s = await read(ctx, 'system.status');
    const flags = await read(ctx, 'system.flags_list');
    const sch = (s.schedules as any[]).map((x) => `${x.lastStatus === 'failed' ? '⚠' : '✅'} ${x.name} ${x.lastRunAt ? String(x.lastRunAt).slice(0, 16) : '-'}`).join('\n');
    const bk = (s.backups as any[]).map((b) => `${b.kind}: ok ${b.lastOkAt ? String(b.lastOkAt).slice(0, 16) : '-'}, fail7d ${b.failures7d}`).join('\n');
    return say(ctx, `api ${s.services.api ? 'ok' : 'down'}, ledger ${s.services.ledger ? 'ok' : 'down'}, bot ${s.services.bot ? 'ok' : 'down'}\n${sch}\n${bk}\n` + (flags.flags as any[]).map((f) => `${f.key}=${f.enabled ? 'on' : 'off'}`).join(' '));
  });

  // ---- buttons: pushes and lists ask for the decision; every decision goes through the API's own confirmation ----
  bot.callbackQuery(/^adm:/, async (ctx) => {
    const data = ctx.callbackQuery.data;
    try {
      if (!isOwner(ctx)) return;   // a forwarded or stale button in any other chat does nothing (the finally answers it)
      const sp = /^adm:sp:(\d{1,4})$/.exec(data);
      if (sp) { try { await supportPage(ctx, Number(sp[1]), true); } catch (e) { await fail(ctx, e); } return; }
      const m =/^adm:(ok|no|ra|rr|fc|fd|cf|cd|aa|ar|us):([0-9a-f-]{1,36})$/.exec(data);
      if (!m) return;
      const [, op, arg] = m as unknown as [string, string, string];
      if (op === 'ok') {
        try { const r = await d.admin.call({ confirm: arg }); await say(ctx, done(ctx, r.status === 'done' ? r.action : 'ok', r)); } catch (e) { await fail(ctx, e); }
      } else if (op === 'no') {
        try { await d.admin.call({ cancel: arg }); await say(ctx, tx(ctx, 'adminCancelled')); } catch (e) { await fail(ctx, e); }
      } else if (/^\d{1,10}$/.test(arg)) {
        const id = Number(arg);
        const table: Record<string, [string, Record<string, unknown>]> = {
          ra: ['finance.refund_approve', { id }], rr: ['finance.refund_reject', { id }], fc: ['finance.flag_review', { id, status: 'confirmed' }], fd: ['finance.flag_review', { id, status: 'dismissed' }],
          cf: ['content.report_status', { id, status: 'fixed' }], cd: ['content.report_status', { id, status: 'dismissed' }], aa: ['moderation.appeal_decide', { id, accept: true }], ar: ['moderation.appeal_decide', { id, accept: false }],
        };
        if (op === 'us') {
          try { const r = await d.admin.call({ name: 'users.card_show', input: { userId: id }, reason: 'owner opened the card via bot' }); await say(ctx, kv((r as { result: unknown }).result)); } catch (e) { await fail(ctx, e); }
        } else { const [name, input] = table[op]!; await propose(ctx, name, input, BUTTON_REASON); }
      }
    } finally {
      await d.answer(ctx.callbackQuery.id);
    }
  });
}

// ---- push messages and the daily summary (the bot asks the API every minute what is new) ----
export interface AdminCursor { refund: number; flag: number; contentReport: number; failedSeen: string[]; summaryDay: string }
export interface CursorStore { load(): Promise<AdminCursor | null>; save(c: AdminCursor): Promise<void> }

/** The cursors live in the owner's bot.user_state row (data.adminCursor): no new table. */
export function pgCursor(sql: Sql, ownerId: number): CursorStore {
  return {
    async load() {
      const [r] = await sql<{ c: AdminCursor | null }[]>`select data -> 'adminCursor' as c from bot.user_state where user_id = ${ownerId}`;
      return r?.c ?? null;
    },
    async save(c) {
      await sql`insert into bot.user_state(user_id, data) values (${ownerId}, jsonb_build_object('adminCursor', ${sql.json(c as never)}::jsonb))
                on conflict (user_id) do update set data = jsonb_set(bot.user_state.data, '{adminCursor}', ${sql.json(c as never)}::jsonb)`;
    },
  };
}

export interface PayQueueHealth { pending: number; failed: number; oldestPendingSeconds: number | null }
const SRC_LINE_MAX = 60;
/** W4 (ARCHA.47): the daily report text. Counts only (no person). Stays under Telegram's 4096 characters: the source list is cut line by line, never in the middle. */
export function formatDailyReport(lang: Lang, day: string, r: any, pq: PayQueueHealth | null): string {
  const n = (v: unknown) => (typeof v === 'number' || typeof v === 'string' ? Number(v) : 0);
  const m = r.money as { recent: { count: number; stars: number }; total: { count: number; stars: number }; refunds: { count: number; stars: number }; refundRequests: number | null } | null;
  const queue = pq ? `${pq.pending} / ${pq.failed}${pq.oldestPendingSeconds === null ? '' : ` (${Math.round(pq.oldestPendingSeconds / 60)} min)`}` : '-';
  const head = fill(t(lang, 'adminDailyReport'), {
    day, u24: n(r.users.h24), u: n(r.users.total), t24: n(r.trees.h24), t: n(r.trees.total), g24: n(r.guesses.h24), g: n(r.guesses.total),
    a24: n(r.active.h24), a: n(r.active.total), a2: n(r.active.twoDays),
    p24: m ? m.recent.count : '-', s24: m ? m.recent.stars : '-', p: m ? m.total.count : '-', s: m ? m.total.stars : '-',
    rf: m ? m.refunds.count : '-', rfs: m ? m.refunds.stars : '-', rq: m?.refundRequests ?? '-',
    ww: n(r.wishes.written), wp: n(r.wishes.pending), wo: n(r.wishes.opened), ws: n(r.wishes.pushSent), wq: n(r.wishes.pushWaiting), wf: n(r.wishes.pushFailed),
    fs: n(r.errors.failedSchedules), nf: n(r.errors.notificationsFailed24h), pq: queue,
  });
  const lines: string[] = [];
  let size = head.length;
  for (const x of r.sources as { source: string; users: number; users24: number; trees: number; guesses: number; purchases: number }[]) {
    const line = `${String(x.source).slice(0, 32)}: +${n(x.users24)} / ${n(x.users)} · ${n(x.trees)} · ${n(x.guesses)} · ${n(x.purchases)}`.slice(0, SRC_LINE_MAX);
    if (size + line.length + 1 > 3900) { lines.push('…'); break; }
    lines.push(line); size += line.length + 1;
  }
  return `${head}\n${lines.join('\n')}`;
}

export function createAdminWatcher(o0: { ownerId: number; admin: AdminPort; send: AdminDeps['send']; store: CursorStore; payQueue?: () => Promise<PayQueueHealth>; lang?: Lang; summaryHourUtc?: number; now?: () => Date; log?: (m: string) => void; /** decision 55a: the button under a push that has none of its own */ footer?: (l: Lang) => Button }) {
  const lang = o0.lang ?? 'uz';
  const o = { ...o0, send: ((chatId, text, buttons) => o0.send(chatId, text, o0.footer ? withFooter(buttons, o0.footer(lang)) : buttons)) as AdminDeps['send'] }; const now = o.now ?? (() => new Date()); const hour = o.summaryHourUtc ?? 4;   // 04:00 UTC = 09:00 in Tashkent
  const T = (k: Key, v: Record<string, string | number> = {}) => fill(t(lang, k), v);
  async function pass(): Promise<{ pushed: number }> {
    const cur = await o.store.load();
    const call = async (name: string, input: Record<string, unknown>) => { const r = await o.admin.call({ name, input }); if (r.status !== 'done') throw new Error('unexpected'); return r.result as any; };
    const poll = await call('inbox.poll', cur ? { refund: cur.refund, flag: cur.flag, contentReport: cur.contentReport, failedSeen: cur.failedSeen } : {});
    const max = (a: number, xs: { id: number }[]) => xs.reduce((m, x) => Math.max(m, x.id), a);
    const next: AdminCursor = {
      refund: max(cur?.refund ?? 0, poll.refunds), flag: max(cur?.flag ?? 0, poll.flags), contentReport: max(cur?.contentReport ?? 0, poll.contentReports),
      failedSeen: [...(cur?.failedSeen ?? []), ...poll.failedSchedules.map((f: any) => f.key as string)].slice(-100), summaryDay: cur?.summaryDay ?? '',
    };
    let pushed = 0;
    // the very first pass only records where things stand: an existing backlog is not dumped into the chat
    if (cur) {
      for (const r of poll.refunds) { await o.send(o.ownerId, T('adminPushRefund', { id: r.id, user: r.userId, charge: shortRef(r.chargeId), reason: r.reason ?? '' }), adminButtons.refund(lang, r.id)); pushed++; }
      for (const f of poll.flags) { await o.send(o.ownerId, T('adminPushFlag', { id: f.id, kind: f.kind, score: f.score, user: f.userId }), adminButtons.flag(lang, f.id)); pushed++; }
      for (const r of poll.contentReports) { await o.send(o.ownerId, T('adminPushReport', { id: r.id, kind: r.targetKind, target: r.questionId ?? r.textKey ?? r.jobId ?? '', reason: r.reason }), adminButtons.report(lang, r.id)); pushed++; }
      // failed schedules are no longer pushed here: each one is an incident (one message, see incident-dispatch.ts)
    }
    const today = now().toISOString().slice(0, 10);
    if (cur && now().getUTCHours() >= hour && cur.summaryDay !== today) {
      // at most once a day: the day is stored BEFORE the summary is asked for, so a slow or failing summary is logged and not retried every minute
      await o.store.save({ ...next, summaryDay: today });
      next.summaryDay = today;
      let s: any = null;
      try { s = await call('inbox.summary', {}); } catch (e) { (o.log ?? (() => {}))(`owner summary not built (${e instanceof Error ? e.name : 'error'})`); }
      if (s) {
        await o.send(o.ownerId, T('adminSummary', { users: s.newUsers, refunds: s.refundRequests ?? '-', flags: s.openFlags ?? '-', reports: s.contentReports, appeals: s.appeals, tickets: s.openTickets ?? '-', failed: s.failedSchedules }));
        pushed++;
        try { await o.send(o.ownerId, formatDailyReport(lang, today, s.report, o.payQueue ? await o.payQueue().catch(() => null) : null)); pushed++; }
        catch (e) { (o.log ?? (() => {}))(`daily report not sent (${e instanceof Error ? e.name : 'error'})`); }
      }
    } else if (!cur) next.summaryDay = today;   // no summary on the first pass of a day that has already started
    await o.store.save(next);
    return { pushed };
  }
  let timer: ReturnType<typeof setInterval> | undefined; let busy = false;
  return {
    pass,
    start(everyMs = 60_000) {
      const go = () => { if (busy) return; busy = true; pass().catch((e) => o.log?.(`admin watcher pass failed (${e instanceof Error ? e.name : 'error'})`)).finally(() => { busy = false; }); };
      go(); timer = setInterval(go, everyMs);
    },
    stop() { if (timer) clearInterval(timer); },
  };
}
