import type { Bot, Context } from 'grammy';
import { LETTER_LIMITS, LETTER_UNLOCK_STARS, POINT_COSTS, linkLetterProblem, tn, uzDative } from '@archajon/shared';
import { t, type Lang } from './i18n.js';
import { LettersError, type Button, type DraftPort, type InboxLetter, type LettersApi, type LettersStatus, type LinkProfile, type LinkReceived, type LinkSent, type SentLetter, type TelegramPort } from './ports.js';

/** ARCHA.63: the wishes box in the chat. All the views live here; bot.ts only wires `registerLetters` and the entry points. */
export const LETTER_MAX_CHARS = 500;
/** Letters shown on one page of a list (a page stays far below Telegram's 4096 characters). */
export const PAGE_SIZE = 5;
const PREVIEW_CHARS = 60;
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const DEFAULT_ZONE = 'Asia/Tashkent';

export interface View { text: string; buttons: Button[][] }
export interface LettersDeps {
  api: LettersApi;
  drafts: DraftPort;
  tg: TelegramPort;
  now: () => Date;
  /** the person's IANA zone (null = unknown: Tashkent) */
  zoneOf: (ctx: Context) => Promise<string | null>;
  langOf: (ctx: Context) => Lang;
  /** rewrites the message a button was pressed on; false = it cannot be edited */
  editHere: (ctx: Context, text: string, buttons: Button[][]) => Promise<boolean>;
  /** a new message in the chat */
  reply: (ctx: Context, text: string, buttons?: Button[][]) => Promise<void>;
  /** the Mini App link (for "make a tree first") */
  open: (ctx: Context, text: string, param?: string) => Button;
  isPrivate: (ctx: Context) => boolean;
  /** `https://t.me/<bot>`: the base of the share link (`?start=mk_<code>`) */
  botLink: string;
  /** the API origin: the terms and privacy pages (`/terms/<lang>`, `/privacy/<lang>`) */
  baseUrl: string;
}

const fill = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
const safeZone = (z: string | null | undefined): string => { try { new Intl.DateTimeFormat('en', { timeZone: z || DEFAULT_ZONE }); return z || DEFAULT_ZONE; } catch { return DEFAULT_ZONE; } };

/** 2027-12-31 in the person's zone. */
export function dateIn(iso: string | Date, zone: string | null | undefined): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: safeZone(zone), year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}
/** 17.12 00:00 in the person's zone: when a daily limit resets. */
export function whenIn(iso: string | Date, zone: string | null | undefined): string {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: safeZone(zone), day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso));
  const g = (k: string) => p.find((x) => x.type === k)!.value;
  return `${g('day')}.${g('month')} ${g('hour')}:${g('minute')}`;
}
/** Whole days and hours left until `iso` (never negative). */
export function countdown(iso: string, now: Date): { d: number; h: number } {
  const ms = Math.max(0, new Date(iso).getTime() - now.getTime());
  return { d: Math.floor(ms / DAY_MS), h: Math.floor((ms % DAY_MS) / HOUR_MS) };
}
const clip = (s: string, n: number) => { const c = [...s.replace(/\s+/g, ' ').trim()]; return c.length > n ? c.slice(0, n).join('') + '…' : c.join(''); };
const hintOf = (letter: string | null, words: string[]): string | null => (letter || words.length ? [letter ? `${letter}…` : null, ...words].filter(Boolean).join(' · ') : null);

const homeButtons = (l: Lang, back = true): Button[][] => [
  [{ text: t(l, 'btnLtInbox'), callbackData: 'lt:in:0' }, { text: t(l, 'btnLtWrite'), callbackData: 'lt:w' }],
  [{ text: t(l, 'btnLtSent'), callbackData: 'lt:s:0' }, { text: t(l, 'btnLtShare'), switchInline: '' }],
  [{ text: t(l, 'btnLkNew'), callbackData: 'lk:new' }, { text: t(l, 'btnLkMine'), callbackData: 'lk:l:0' }],
  ...(back ? [[{ text: t(l, 'btnBack'), callbackData: 'how:back' }]] : []),
];
const backHome = (l: Lang): Button[] => [{ text: t(l, 'btnBack'), callbackData: 'lt:home' }];

export function homeView(l: Lang, s: LettersStatus, now: Date, zone: string | null): View {
  if (!s.hasTree) return { text: t(l, 'ltNoTree'), buttons: [] };   // bot.ts adds the Mini App button (it knows the link)
  const lines = [t(l, 'ltHead'), ''];
  lines.push(s.state === 'none' ? t(l, 'ltStateNone') : s.state === 'waiting' ? fill(tn(l, 'ltStateWaiting', s.total), { n: s.total }) : s.state === 'openingDay' ? fill(tn(l, 'ltStateOpening', s.total), { n: s.total }) : fill(tn(l, 'ltStateOpened', s.total), { n: s.total, o: s.opened }));
  if ((s.state === 'none' || s.state === 'waiting') && s.opensAt) {
    const c = countdown(s.opensAt, now);
    lines.push(fill(t(l, 'ltCountdown'), { d: c.d, h: c.h, date: dateIn(s.opensAt, zone) }));
  }
  const hint = s.latestHint ? hintOf(s.latestHint.letter, s.latestHint.words) : null;
  if (hint) lines.push(fill(t(l, 'ltHintLine'), { hint }));
  lines.push('', t(l, 'ltHowTo'), '', fill(tn(l, 'ltLeft', s.limits.remaining), { n: s.limits.remaining }));
  return { text: lines.join('\n'), buttons: homeButtons(l) };
}

const pageOf = <T>(all: T[], page: number): { items: T[]; page: number; pages: number } => {
  const pages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
  const p = Math.min(Math.max(0, page), pages - 1);
  return { items: all.slice(p * PAGE_SIZE, (p + 1) * PAGE_SIZE), page: p, pages };
};
const pager = (l: Lang, key: 'in' | 's', page: number, pages: number): Button[] => [
  ...(page > 0 ? [{ text: t(l, 'btnLtPrev'), callbackData: `lt:${key}:${page - 1}` }] : []),
  ...(page < pages - 1 ? [{ text: t(l, 'btnLtNext'), callbackData: `lt:${key}:${page + 1}` }] : []),
];

export function inboxView(l: Lang, all: InboxLetter[], zone: string | null, pageNo: number): View {
  const n = all.length;
  if (n === 0) return { text: `${fill(tn(l, 'ltInboxHead', 0), { n: 0 })}\n\n${t(l, 'ltInboxEmpty')}`, buttons: [backHome(l)] };
  // numbered in the order they were written (№1 = the oldest), newest first on screen
  const numbered = all.map((x, i) => ({ x, k: i + 1 })).reverse();
  const { items, page, pages } = pageOf(numbered, pageNo);
  const lines = [fill(tn(l, 'ltInboxHead', n), { n }) + (pages > 1 ? `  ${page + 1}/${pages}` : ''), ''];
  const rows: Button[][] = [];
  for (const { x, k } of items) {
    const mark = x.blocked ? ' 🚫' : '';
    if (x.opened) lines.push(`📩 №${k} · ${(x.self ? t(l, 'ltSelfName') : x.authorName ?? t(l, 'ltAnon'))}${mark}:\n${x.body}`);
    else lines.push(`🔒 №${k} · ${x.self ? t(l, 'ltSelfName') : hintOf(x.hintLetter, x.hintWords) ?? t(l, 'ltAnon')} · ${dateIn(x.opensAt, zone)}${mark}`);
    lines.push('');
    if (x.self) continue;
    const row: Button[] = [];
    if (!x.opened) row.push({ text: fill(t(l, 'btnLtOpenOne'), { k }), callbackData: `lt:o:${x.id}:${page}` });
    row.push({ text: fill(t(l, x.blocked ? 'btnLtUnblock' : 'btnLtBlock'), { k }), callbackData: `lt:b:${x.id}:${x.blocked ? 0 : 1}:${page}` });
    rows.push(row);
  }
  const closed = all.filter((x) => !x.opened && !x.self).length;
  if (closed > 1) rows.push([{ text: t(l, 'btnLtOpenAll'), callbackData: `lt:oa:${page}` }]);
  const pg = pager(l, 'in', page, pages);
  return { text: lines.join('\n').trimEnd(), buttons: [...rows, ...(pg.length ? [pg] : []), backHome(l)] };
}

export function sentView(l: Lang, all: SentLetter[], zone: string | null, pageNo: number): View {
  if (all.length === 0) return { text: `${fill(t(l, 'ltSentHead'), { n: 0 })}\n\n${t(l, 'ltSentEmpty')}`, buttons: [backHome(l)] };
  const { items, page, pages } = pageOf(all.map((x, i) => ({ x, k: all.length - i })), pageNo);   // newest first: the newest has the highest number
  const lines = [fill(t(l, 'ltSentHead'), { n: all.length }) + (pages > 1 ? `  ${page + 1}/${pages}` : ''), ''];
  const dels: Button[] = [];
  for (const { x, k } of items) {
    const status = x.status === 'opened' ? t(l, x.openedByOwner ? 'ltStOwner' : 'ltStOpened') : fill(t(l, 'ltStSealed'), { date: dateIn(x.opensAt, zone) });
    lines.push(`№${k} → ${x.self ? t(l, 'ltSelfName') : x.recipientName ?? t(l, 'ltAnon')} · ${dateIn(x.createdAt, zone)}`, status, `«${clip(x.body, PREVIEW_CHARS)}»`, '');
    if (x.canDelete) dels.push({ text: fill(t(l, 'btnLtDelete'), { k }), callbackData: `lt:d:${x.id}:${page}` });
  }
  const pg = pager(l, 's', page, pages);
  return { text: lines.join('\n').trimEnd(), buttons: [...(dels.length ? [dels] : []), ...(pg.length ? [pg] : []), backHome(l)] };
}

/** Letters by link (migration 0046): the home of a person WITHOUT a tree (the tree owners reach the same views from the box). */
export function linkHomeView(l: Lang, remaining: number): View {
  return { text: fill(t(l, 'lkHome'), { left: fill(t(l, 'ltLeft'), { n: remaining }) }), buttons: [[{ text: t(l, 'btnLkNew'), callbackData: 'lk:new' }, { text: t(l, 'btnLkMine'), callbackData: 'lk:l:0' }], [{ text: t(l, 'btnBack'), callbackData: 'how:back' }]] };
}

/** The lists of link letters: what came to me (№1 = the first I took) and what I wrote, both newest first; one page shows PAGE_SIZE of each. */
export function linkListView(l: Lang, data: { received: LinkReceived[]; sent: LinkSent[] }, zone: string | null, pageNo: number, botLink: string): View {
  const { received, sent } = data;
  if (received.length === 0 && sent.length === 0) return { text: `${t(l, 'lkListHead')}\n\n${t(l, 'lkListEmpty')}`, buttons: [[{ text: t(l, 'btnLkNew'), callbackData: 'lk:new' }], [{ text: t(l, 'btnBack'), callbackData: 'lt:home' }]] };
  const rcv = pageOf(received.map((x, i) => ({ x, k: i + 1 })).reverse(), pageNo);
  const snt = pageOf(sent.map((x, i) => ({ x, k: sent.length - i })), pageNo);
  const pages = Math.max(rcv.pages, snt.pages);
  const page = Math.min(Math.max(0, pageNo), pages - 1);
  const lines = [t(l, 'lkListHead') + (pages > 1 ? `  ${page + 1}/${pages}` : ''), ''];
  const rows: Button[][] = [];
  if (rcv.items.length) lines.push(fill(t(l, 'lkRecvHead'), { n: received.length }), '');
  for (const { x, k } of rcv.items) {
    const mark = x.blocked ? ' 🚫' : '';
    if (x.opened) lines.push(`📩 №${k} · ${x.authorName ?? t(l, 'ltAnon')}${mark}:\n${x.body}`);
    else lines.push(`🔒 №${k} · ${hintOf(x.hintLetter, x.hintWords) ?? t(l, 'ltAnon')} · ${dateIn(x.opensAt, zone)}${mark}`);
    lines.push('');
    const row: Button[] = [];
    if (!x.opened) row.push({ text: fill(t(l, 'btnLtOpenOne'), { k }), callbackData: `lk:o:${x.id}:${page}` });
    row.push({ text: fill(t(l, x.blocked ? 'btnLtUnblock' : 'btnLtBlock'), { k }), callbackData: `lk:b:${x.id}:${x.blocked ? 0 : 1}:${page}` }, { text: fill(t(l, 'btnLkReport'), { k }), callbackData: `lk:r:${x.id}:${page}` });
    rows.push(row);
  }
  if (snt.items.length) lines.push(fill(t(l, 'lkSentHead'), { n: sent.length }), '');
  const dels: Button[] = [];
  for (const { x, k } of snt.items) {
    const st = x.status === 'opened' ? t(l, 'lkStOpened') : x.status === 'sealed' ? fill(t(l, 'lkStSealed'), { date: dateIn(x.opensAt ?? x.createdAt, zone) }) : x.status === 'expired' ? t(l, 'lkStExpired') : fill(t(l, 'lkStWaiting'), { date: dateIn(x.expiresAt, zone) });
    lines.push(`№${k} · ${x.anonymous ? t(l, 'ltAnon') : t(l, 'lkAsName')} · ${dateIn(x.createdAt, zone)}`, st, `«${clip(x.body, PREVIEW_CHARS)}»`);
    if (x.status === 'waiting') lines.push(`🔗 ${botLink}?start=mk_${x.code}`);
    lines.push('');
    if (x.canDelete) dels.push({ text: fill(t(l, 'btnLtDelete'), { k }), callbackData: `lk:d:${x.id}:${page}` });
  }
  const nav: Button[] = [...(page > 0 ? [{ text: t(l, 'btnLtPrev'), callbackData: `lk:l:${page - 1}` }] : []), ...(page < pages - 1 ? [{ text: t(l, 'btnLtNext'), callbackData: `lk:l:${page + 1}` }] : [])];
  return { text: lines.join('\n').trimEnd(), buttons: [...rows, ...(dels.length ? [dels] : []), ...(nav.length ? [nav] : []), [{ text: t(l, 'btnLkNew'), callbackData: 'lk:new' }], backHome(l)] };
}

/** The numbers of letters in the inbox, as the lists show them (№1 = the oldest). */
const numberOf = (all: { id: number }[], id: number): number => all.findIndex((x) => x.id === id) + 1;

/** Wires the box into the bot; returns the entry point for /maktub and the menu button (`edit`: rewrite the pressed message instead of sending a new one). */
export function registerLetters(bot: Bot, d: LettersDeps): { open: (ctx: Context, edit: boolean) => Promise<void>; claim: (ctx: Context, code: string) => Promise<void> } {
  const uidOf = (ctx: Context): number => ctx.from!.id;
  const zone = (ctx: Context) => d.zoneOf(ctx).catch(() => null);

  /** Puts a view on the pressed message (or a new one when it cannot be edited). */
  const show = async (ctx: Context, v: View, edit = true) => {
    if (edit && ctx.callbackQuery?.message && (await d.editHere(ctx, v.text, v.buttons))) return;
    await d.reply(ctx, v.text, v.buttons);
  };
  const noTree = (ctx: Context, l: Lang): View => ({ text: t(l, 'ltNoTree'), buttons: [[d.open(ctx, t(l, 'btnCreate'))], [{ text: t(l, 'btnBack'), callbackData: 'how:back' }]] });

  /** The status message: /maktub, the menu button and "Orqaga" from the lists. */
  const home = async (ctx: Context, edit: boolean) => {
    const l = d.langOf(ctx);
    let v: View;
    try {
      const s = await d.api.status(uidOf(ctx));
      v = s.hasTree ? homeView(l, s, d.now(), await zone(ctx)) : linkHomeView(l, s.limits.remaining);
    } catch (e) {
      v = e instanceof LettersError && e.code === 'NO_ACCOUNT' ? linkHomeView(l, LETTER_LIMITS.daily) : { text: t(l, 'tempError'), buttons: [] };
    }
    await show(ctx, v, edit);
  };
  const profileOf = (ctx: Context): LinkProfile => ({ firstName: ctx.from?.first_name ?? '', username: ctx.from?.username });
  const linkErr = (l: Lang, e: unknown): string => {
    const code = e instanceof LettersError ? e.code : '';
    return code === 'LINK_TAKEN' ? t(l, 'errLinkTaken') : code === 'OWN_LINK' ? t(l, 'errOwnLink') : code === 'LINK_EXPIRED' ? t(l, 'errExpired') : code === 'LINK_NOT_FOUND' ? t(l, 'errNotFound')
      : code === 'BLOCKED' ? t(l, 'errLetterBlocked') : code === 'LINK_PENDING_LIMIT' ? t(l, 'errLinkPending') : code === 'INSUFFICIENT_POINTS' ? t(l, 'ltNoPoints') : t(l, 'tempError');
  };
  /** The chat copy of the Mini App gate (terms + privacy, then an age band), shown before a link letter is written or taken. `arg`: 'n' (new letter) or 'c:<code>' (the link being opened). */
  const gateView = (l: Lang, g: { consented: boolean; band: string | null; ageOk: boolean }, arg: string): View | null => {
    if (g.band !== null && !g.ageOk) return { text: `${t(l, 'uiUnder13Title')}\n\n${t(l, 'uiUnder13Body')}`, buttons: [] };
    if (!g.consented) {
      return { text: t(l, 'gtConsent'), buttons: [[{ text: t(l, 'btnTerms'), url: `${d.baseUrl}/terms/${l}` }, { text: t(l, 'btnPrivacy'), url: `${d.baseUrl}/privacy/${l}` }], [{ text: t(l, 'btnConsentOk'), callbackData: `gt:ok:${arg}` }]] };
    }
    if (g.band === null) {
      const b = (k: 'uiAgeU13' | 'uiAge13' | 'uiAge16' | 'uiAge18', band: string): Button => ({ text: t(l, k), callbackData: `gt:a:${band}:${arg}` });
      return { text: `${t(l, 'uiAgeTitle')}\n${t(l, 'uiAgeHint')}`, buttons: [[b('uiAgeU13', 'under13')], [b('uiAge13', '13_15'), b('uiAge16', '16_17')], [b('uiAge18', '18plus')]] };
    }
    return null;
  };
  const GATE_CODES = ['CONSENT_REQUIRED', 'AGE_REQUIRED', 'AGE_RESTRICTED'];
  /** The first step of the gate for this person, or null when nothing is missing. */
  const gateFor = async (ctx: Context, arg: string): Promise<View | null> => gateView(d.langOf(ctx), await d.api.gate(uidOf(ctx), profileOf(ctx)), arg);
  const linkList = async (ctx: Context, page: number, toast?: string) => {
    const l = d.langOf(ctx);
    await show(ctx, linkListView(l, await d.api.linkList(uidOf(ctx)), await zone(ctx), page, d.botLink));
    return toast;
  };
  const failText = (l: Lang, e: unknown): string => (e instanceof LettersError && e.code === 'INSUFFICIENT_POINTS' ? t(l, 'ltNoPoints') : e instanceof LettersError && e.code === 'ALREADY_OPEN' ? t(l, 'errAlreadyOpen') : e instanceof LettersError && e.code === 'NOTHING_TO_OPEN' ? t(l, 'errNothingToOpen') : e instanceof LettersError && e.code === 'SELF_SEALED' ? t(l, 'errSelfSealed') : t(l, 'tempError'));

  const inbox = async (ctx: Context, page: number, toast?: string) => {
    const l = d.langOf(ctx);
    await show(ctx, inboxView(l, await d.api.inbox(uidOf(ctx)), await zone(ctx), page));
    return toast;
  };
  const sent = async (ctx: Context, page: number, toast?: string) => {
    const l = d.langOf(ctx);
    await show(ctx, sentView(l, await d.api.sent(uidOf(ctx)), await zone(ctx), page));
    return toast;
  };

  bot.callbackQuery(/^lt:/, async (ctx) => {
    const l = d.langOf(ctx);
    const uid = uidOf(ctx);
    const parts = ctx.callbackQuery.data.split(':');   // lt:<op>:<a>:<b>:<c>
    const [, op, a, b, c] = parts;
    let toast: string | undefined;
    try {
      if (!ctx.callbackQuery.message || !d.isPrivate(ctx)) return;   // the box lives in the private chat only
      switch (op) {
        case 'home': await home(ctx, true); break;
        case 'in': toast = await inbox(ctx, Number(a) || 0); break;
        case 's': toast = await sent(ctx, Number(a) || 0); break;
        case 'o': {   // ask before spending: one letter, price in points or Stars
          const all = await d.api.inbox(uid);
          const id = Number(a); const page = Number(b) || 0;
          const k = numberOf(all, id);
          const rows: Button[][] = [[{ text: fill(t(l, 'btnLtOpenPts'), { n: POINT_COSTS.letter_unlock }), callbackData: `lt:op:${id}:${page}` }]];
          const inv = await d.api.invoice(uid, id).catch(() => null);
          if (inv) rows.push([{ text: fill(t(l, 'btnLtOpenStars'), { n: inv.stars }), url: inv.link }]);
          rows.push([{ text: t(l, 'btnBack'), callbackData: `lt:in:${page}` }]);
          await show(ctx, { text: fill(t(l, 'ltOpenOne'), { k: k || id, pts: POINT_COSTS.letter_unlock, stars: LETTER_UNLOCK_STARS.one }), buttons: rows });
          break;
        }
        case 'op': { await d.api.unlock(uid, Number(a)); toast = await inbox(ctx, Number(b) || 0, t(l, 'ltOpenedOne')); break; }
        case 'oa': {
          const all = await d.api.inbox(uid);
          const closed = all.filter((x) => !x.opened && !x.self).length;
          const page = Number(a) || 0;
          const rows: Button[][] = [[{ text: fill(t(l, 'btnLtOpenPts'), { n: POINT_COSTS.letters_unlock_all }), callbackData: `lt:oap:${page}` }]];
          const inv = await d.api.invoice(uid, null).catch(() => null);
          if (inv) rows.push([{ text: fill(t(l, 'btnLtOpenStars'), { n: inv.stars }), url: inv.link }]);
          rows.push([{ text: t(l, 'btnBack'), callbackData: `lt:in:${page}` }]);
          await show(ctx, { text: fill(tn(l, 'ltOpenAll', closed), { n: closed, pts: POINT_COSTS.letters_unlock_all, stars: LETTER_UNLOCK_STARS.all }), buttons: rows });
          break;
        }
        case 'oap': { const r = await d.api.unlockAll(uid); toast = await inbox(ctx, Number(a) || 0, fill(tn(l, 'ltOpenedAll', r.opened), { n: r.opened })); break; }
        case 'b': { await d.api.block(uid, Number(a), b === '1'); toast = await inbox(ctx, Number(c) || 0, t(l, b === '1' ? 'ltBlockedDone' : 'ltUnblockedDone')); break; }
        case 'd': {
          const all = await d.api.sent(uid);
          const k = all.length - all.findIndex((x) => x.id === Number(a));
          await show(ctx, { text: fill(t(l, 'ltDeleteAsk'), { k }), buttons: [[{ text: t(l, 'btnLtDeleteYes'), callbackData: `lt:dy:${a}:${b}` }, { text: t(l, 'btnLtCancel'), callbackData: `lt:s:${b}` }]] });
          break;
        }
        case 'dy': { await d.api.remove(uid, Number(a)); toast = await sent(ctx, Number(b) || 0, t(l, 'ltDeleted')); break; }
        case 'w': {   // who do we write to / the chosen recipient
          if (a === undefined) {
            const [{ targets }, s] = await Promise.all([d.api.targets(uid), d.api.status(uid)]);
            if (!s.hasTree) { await show(ctx, noTree(ctx, l)); break; }
            const rows: Button[][] = targets.map((x) => [{ text: x.name ?? t(l, 'ltAnon'), callbackData: `lt:w:${x.treeId}` }]);
            rows.push([{ text: t(l, 'btnLtSelf'), callbackData: 'lt:w:self' }], backHome(l));
            await show(ctx, { text: `${t(l, 'ltWhoHead')}${targets.length ? '' : `\n\n${t(l, 'ltWhoEmpty')}`}`, buttons: rows });
            break;
          }
          const s = await d.api.status(uid);
          if (s.limits.remaining <= 0) { await show(ctx, { text: fill(t(l, 'ltLimitDay'), { n: s.limits.dailyLimit, when: whenIn(s.limits.resetsAt, await zone(ctx)) }), buttons: [backHome(l)] }); break; }
          const self = a === 'self';
          let name = t(l, 'ltSelfName');
          if (!self) name = (await d.api.targets(uid)).targets.find((x) => x.treeId === a)?.name ?? t(l, 'ltAnon');
          await d.drafts.begin(uid, self ? 'self' : a!, name);
          const left = fill(tn(l, 'ltLeft', s.limits.remaining), { n: s.limits.remaining });
          const text = self ? fill(t(l, 'ltAskSelf'), { date: dateIn(s.selfOpensAt ?? d.now(), await zone(ctx)), left }) : fill(t(l, 'ltAsk'), { name, nameGa: l === 'uz' ? uzDative(name) : name, left });
          await show(ctx, { text, buttons: [[{ text: t(l, 'btnLtCancel'), callbackData: 'lt:x' }]] });
          break;
        }
        case 'x': { await d.drafts.clear(uid); await show(ctx, { text: t(l, 'ltCancelled'), buttons: [backHome(l)] }); break; }
        case 'seal': {
          const dr = await d.drafts.get(uid);
          if (!dr?.text) { await show(ctx, { text: t(l, 'ltExpired'), buttons: [backHome(l)] }); break; }
          await seal(ctx, l, uid, dr as { target: string; name: string; text: string });
          break;
        }
        default: break;
      }
    } catch (e) {
      toast = failText(l, e);
    } finally {
      await d.tg.answerCallbackQuery(ctx.callbackQuery.id, toast);
    }
  });

  /** The buttons of letters by link: write (draft target 'link'), choose the name, send, the lists, opening early, blocking, reporting, taking back. */
  bot.callbackQuery(/^lk:/, async (ctx) => {
    const l = d.langOf(ctx);
    const uid = uidOf(ctx);
    const [, op, a, b, c] = ctx.callbackQuery.data.split(':');   // lk:<op>:<a>:<b>:<c>
    let toast: string | undefined;
    try {
      if (!ctx.callbackQuery.message || !d.isPrivate(ctx)) return;
      switch (op) {
        case 'new': {
          const gv = await gateFor(ctx, 'n');
          if (gv) { await show(ctx, gv); break; }
          const s = await d.api.status(uid).catch(() => null);   // no account yet = nothing written yet
          const left = s?.limits.remaining ?? LETTER_LIMITS.daily;
          if (left <= 0 && s) { await show(ctx, { text: fill(t(l, 'ltLimitDay'), { n: s.limits.dailyLimit, when: whenIn(s.limits.resetsAt, await zone(ctx)) }), buttons: [backHome(l)] }); break; }
          await d.drafts.begin(uid, 'link', '');
          await show(ctx, { text: fill(t(l, 'lkAsk'), { left: fill(t(l, 'ltLeft'), { n: left }) }), buttons: [[{ text: t(l, 'btnLtCancel'), callbackData: 'lt:x' }]] });
          break;
        }
        case 'go': {   // a = 1: with my name, 0: anonymous
          const dr = await d.drafts.get(uid);
          if (dr?.target !== 'link' || !dr.text) { await show(ctx, { text: t(l, 'ltExpired'), buttons: [backHome(l)] }); break; }
          try {
            const r = await d.api.linkCreate(uid, dr.text, a !== '1', profileOf(ctx));
            await d.drafts.clear(uid);
            const link = `${d.botLink}?start=mk_${r.code}`;
            await show(ctx, {
              text: fill(t(l, 'lkReady'), { link, left: fill(t(l, 'ltLeft'), { n: r.remaining }) }),
              buttons: [[{ text: t(l, 'btnLkShare'), url: `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(t(l, 'lkShareText'))}` }], [{ text: t(l, 'btnLkMine'), callbackData: 'lk:l:0' }], backHome(l)],
            });
          } catch (e) {
            const code = e instanceof LettersError ? e.code : '';
            if (code === 'LETTER_LIMIT_DAY') {
              await d.drafts.clear(uid);
              const s = await d.api.status(uid).catch(() => null);
              await show(ctx, { text: fill(t(l, 'ltLimitDay'), { n: s?.limits.dailyLimit ?? LETTER_LIMITS.daily, when: s ? whenIn(s.limits.resetsAt, await zone(ctx)) : '' }), buttons: [backHome(l)] });
            } else if (code === 'LETTER_TEXT_INVALID' || code === 'TEXT_BLOCKED') { await d.drafts.clear(uid); await show(ctx, { text: t(l, 'errInvalid'), buttons: [backHome(l)] }); }
            else if (code === 'LINK_PENDING_LIMIT') { await d.drafts.clear(uid); await show(ctx, { text: t(l, 'errLinkPending'), buttons: [[{ text: t(l, 'btnLkMine'), callbackData: 'lk:l:0' }], backHome(l)] }); }
            else throw e;   // a hiccup keeps the draft: the person presses the button again
          }
          break;
        }
        case 'l': toast = await linkList(ctx, Number(a) || 0); break;
        case 'o': {
          const k = (await d.api.linkList(uid)).received.findIndex((x) => x.id === Number(a)) + 1;
          const rows: Button[][] = [[{ text: fill(t(l, 'btnLtOpenPts'), { n: POINT_COSTS.letter_unlock }), callbackData: `lk:op:${a}:${b}` }]];
          const inv = await d.api.linkInvoice(uid, Number(a)).catch(() => null);   // no invoice (Telegram or ledger hiccup): the points button still works
          if (inv) rows.push([{ text: fill(t(l, 'btnLtOpenStars'), { n: inv.stars }), url: inv.link }]);
          rows.push([{ text: t(l, 'btnBack'), callbackData: `lk:l:${b}` }]);
          await show(ctx, { text: fill(t(l, 'lkOpenOne'), { k: k || Number(a), pts: POINT_COSTS.letter_unlock, stars: LETTER_UNLOCK_STARS.one }), buttons: rows });
          break;
        }
        case 'op': { await d.api.linkUnlock(uid, Number(a)); toast = await linkList(ctx, Number(b) || 0, t(l, 'ltOpenedOne')); break; }
        case 'b': { await d.api.linkBlock(uid, Number(a), b === '1'); toast = await linkList(ctx, Number(c) || 0, t(l, b === '1' ? 'ltBlockedDone' : 'ltUnblockedDone')); break; }
        case 'r': { await d.api.linkReport(uid, Number(a)); toast = await linkList(ctx, Number(b) || 0, t(l, 'lkReported')); break; }
        case 'd': {
          const sent = (await d.api.linkList(uid)).sent;
          const i = sent.findIndex((x) => x.id === Number(a));
          await show(ctx, { text: fill(t(l, 'ltDeleteAsk'), { k: i < 0 ? Number(a) : sent.length - i }), buttons: [[{ text: t(l, 'btnLtDeleteYes'), callbackData: `lk:dy:${a}:${b}` }, { text: t(l, 'btnLtCancel'), callbackData: `lk:l:${b}` }]] });
          break;
        }
        case 'dy': { await d.api.linkDelete(uid, Number(a)); toast = await linkList(ctx, Number(b) || 0, t(l, 'ltDeleted')); break; }
        default: break;
      }
    } catch (e) {
      toast = linkErr(l, e);
    } finally {
      await d.tg.answerCallbackQuery(ctx.callbackQuery.id, toast);
    }
  });

  /** `/start mk_<code>`: the first person to open the link takes the letter; the answer says when the envelope opens. */
  const claim = async (ctx: Context, code: string) => {
    const l = d.langOf(ctx);
    const uid = uidOf(ctx);
    try {
      const r = await d.api.linkClaim(uid, code, profileOf(ctx));
      const k = (await d.api.linkList(uid).catch(() => null))?.received.findIndex((x) => x.id === r.id) ?? -1;
      const z = await zone(ctx);
      await d.reply(ctx, fill(t(l, r.status === 'claimed' ? 'lkClaimed' : 'lkClaimedAgain'), { date: dateIn(r.opensAt, z), tz: z ?? DEFAULT_ZONE }),
        [[{ text: t(l, 'btnLkReply'), callbackData: 'lk:new' }], [d.open(ctx, t(l, 'btnCreate'))], [{ text: t(l, 'btnLkMine'), callbackData: 'lk:l:0' }, { text: fill(t(l, 'btnLkReport'), { k: k < 0 ? r.id : k + 1 }), callbackData: `lk:r:${r.id}:0` }]]);
    } catch (e) {
      if (e instanceof LettersError && GATE_CODES.includes(e.code)) {
        const gv = await gateFor(ctx, `c:${code}`).catch(() => null);
        if (gv) { await d.reply(ctx, gv.text, gv.buttons); return; }
      }
      await d.reply(ctx, linkErr(l, e));
    }
  };

  /** The gate buttons: `gt:ok:<arg>` accepts terms + privacy, `gt:a:<band>:<arg>` declares the age; then the thing the person came for goes on. */
  bot.callbackQuery(/^gt:/, async (ctx) => {
    const l = d.langOf(ctx);
    const uid = uidOf(ctx);
    const [, op, ...rest] = ctx.callbackQuery.data.split(':');
    let toast: string | undefined;
    try {
      if (!ctx.callbackQuery.message || !d.isPrivate(ctx)) return;
      const band = op === 'a' ? rest.shift() : undefined;
      const arg = rest.join(':');
      if (op === 'ok') await d.api.consent(uid, profileOf(ctx));
      else if (op === 'a' && (band === 'under13' || band === '13_15' || band === '16_17' || band === '18plus')) {
        if ((await d.api.age(uid, band, profileOf(ctx))) === 'blocked') {
          await show(ctx, { text: `${t(l, 'uiUnder13Title')}\n\n${t(l, 'uiUnder13Body')}`, buttons: [] });
          return;
        }
      } else return;
      const next = await gateFor(ctx, arg);
      if (next) { await show(ctx, next); return; }
      if (arg.startsWith('c:')) { await show(ctx, { text: t(l, 'gtDone'), buttons: [] }); await claim(ctx, arg.slice(2)); }
      else await show(ctx, { text: t(l, 'gtDone'), buttons: [[{ text: t(l, 'btnLkNew'), callbackData: 'lk:new' }]] });
    } catch {
      toast = t(l, 'tempError');
    } finally {
      await d.tg.answerCallbackQuery(ctx.callbackQuery.id, toast);
    }
  });

  const seal = async (ctx: Context, l: Lang, uid: number, dr: { target: string; name: string; text: string }) => {
    const z = await zone(ctx);
    try {
      let treeId = dr.target;
      if (dr.target === 'self') {
        const s = await d.api.status(uid);
        if (!s.treeId) { await show(ctx, noTree(ctx, l)); return; }
        treeId = s.treeId;
      }
      const r = await d.api.write(uid, treeId, dr.text, dr.target === 'self');
      await d.drafts.clear(uid);
      await show(ctx, { text: `${fill(t(l, 'ltSealed'), { date: dateIn(r.opensAt, z) })}\n\n${fill(tn(l, 'ltLeft', r.remaining), { n: r.remaining })}`, buttons: [[{ text: t(l, 'btnLtWrite'), callbackData: 'lt:w' }], backHome(l)] });
    } catch (e) {
      const code = e instanceof LettersError ? e.code : '';
      if (code === 'LETTER_LIMIT_DAY' || code === 'LETTER_LIMIT_TREE' || code === 'BLOCKED') {
        await d.drafts.clear(uid);
        const s = await d.api.status(uid).catch(() => null);
        const when = s ? whenIn(s.limits.resetsAt, z) : '';
        const text = code === 'BLOCKED' ? t(l, 'errLetterBlocked')
          : code === 'LETTER_LIMIT_DAY' ? fill(t(l, 'ltLimitDay'), { n: s?.limits.dailyLimit ?? LETTER_LIMITS.daily, when })
          : fill(tn(l, 'ltLimitTree', LETTER_LIMITS.perTree), { n: LETTER_LIMITS.perTree, when });
        await show(ctx, { text, buttons: [backHome(l)] });
        return;
      }
      throw e;   // a hiccup keeps the draft: the person presses "Muhrlash" again
    }
  };

  // The text of the letter: a plain private message while a draft waits for it. Commands and everything else go on to the other handlers.
  bot.on('message:text', async (ctx, next) => {
    if (!d.isPrivate(ctx) || ctx.message.text.startsWith('/')) return next();
    const dr = await d.drafts.get(ctx.from.id).catch(() => null);
    if (!dr) return next();
    const l = d.langOf(ctx);
    const text = ctx.message.text.trim();
    if (dr.target === 'link') {   // letter by link: the text is checked here for a friendly answer; the API checks again
      const problem = linkLetterProblem(text);
      if (problem) return d.reply(ctx, t(l, problem === 'TOO_SHORT' ? 'lkTooShort' : problem === 'TOO_LONG' ? 'lkTooLong' : 'lkHasLink'));
      await d.drafts.setText(ctx.from.id, text);
      return d.reply(ctx, fill(t(l, 'lkPickName'), { text: clip(text, LETTER_MAX_CHARS) }), [[{ text: t(l, 'btnLkName'), callbackData: 'lk:go:1' }, { text: t(l, 'btnLkAnon'), callbackData: 'lk:go:0' }], [{ text: t(l, 'btnLtCancel'), callbackData: 'lt:x' }]]);
    }
    if ([...text].length > LETTER_MAX_CHARS) return d.reply(ctx, t(l, 'ltTooLong'));
    await d.drafts.setText(ctx.from.id, text);
    await d.reply(ctx, fill(t(l, 'ltPreview'), { text: clip(text, LETTER_MAX_CHARS), name: dr.name, nameGa: l === 'uz' ? uzDative(dr.name) : dr.name }), [[{ text: t(l, 'btnLtSeal'), callbackData: 'lt:seal' }, { text: t(l, 'btnLtCancel'), callbackData: 'lt:x' }]]);
  });

  return { open: home, claim };
}
