import { GREETING_LOOKS, fillNamed, isGreetingLook, type GreetingLook } from '@archajon/shared';
import type { LookPictures } from './look-pictures.js';
import type { Bot, Context } from 'grammy';
import { cardName } from '@archajon/shared';
import { defaultName, envelopeText, greetingOf, isGreetingKind, kindButtons, readyTexts, textsView, whenLine, type GreetingKindId } from './greetings.js';
import { DEFAULT_ZONE, countdown, countdownParts, countdownText, dateIn, whenIn, LETTER_LIMITS, LETTER_UNLOCK_STARS, POINT_COSTS, linkLetterProblem, tn, uzDative } from '@archajon/shared';
import { t, type Lang } from './i18n.js';
import { paginate, pagerRow } from './pager.js';
import { LettersError, type Button, type DraftPort, type InboxLetter, type LettersApi, type LettersStatus, type LinkProfile, type LinkReceived, type LinkSent, type SentLetter, type TelegramPort } from './ports.js';

/** ARCHA.63: the wishes box in the chat. All the views live here; bot.ts only wires `registerLetters` and the entry points. */
export const LETTER_MAX_CHARS = 500;
const PREVIEW_CHARS = 60;
const chunk = <T>(a: T[], n: number): T[][] => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, (i + 1) * n));

/** The date helpers live in @archajon/shared (one source); re-exported for the bot's tests and views. */
export { countdown, dateIn, whenIn };
export interface View { text: string; buttons: Button[][] }
export interface LettersDeps {
  /** the greeting look pictures (PR 2); absent in tests that do not use them */
  looks?: LookPictures;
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

const fill = (s: string, vars: Record<string, string | number>) => fillNamed(s, vars);
const clip = (s: string, n: number) => { const c = [...s.replace(/\s+/g, ' ').trim()]; return c.length > n ? c.slice(0, n).join('') + '…' : c.join(''); };
const hintOf = (letter: string | null, words: string[]): string | null => (letter || words.length ? [letter ? `${letter}…` : null, ...words].filter(Boolean).join(' · ') : null);

const homeButtons = (l: Lang, back = true): Button[][] => [
  [{ text: t(l, 'btnLtInbox'), callbackData: 'lt:in:0' }, { text: t(l, 'btnLtWrite'), callbackData: 'lt:w' }],
  [{ text: t(l, 'btnLtSent'), callbackData: 'lt:s:0' }, { text: t(l, 'btnLtShare'), switchInline: '' }],
  [{ text: t(l, 'btnLkNew'), callbackData: 'lk:new' }, { text: t(l, 'btnLkMine'), callbackData: 'lk:l:0' }],
  [{ text: t(l, 'btnGrNew'), callbackData: 'tb:k' }],   // ideas 16-18: a greeting is found from the box, the tree owner's place
  ...(back ? [[{ text: t(l, 'btnBack'), callbackData: 'how:back' }]] : []),
];
export const backHome = (l: Lang): Button[] => [{ text: t(l, 'btnBack'), callbackData: 'lt:home' }];
/** The step that waits for a text keeps a way out under every message it sends (decision 55a). */
const cancelRow = (l: Lang): Button[][] => [[{ text: t(l, 'btnLtCancel'), callbackData: 'lt:x' }]];

export function homeView(l: Lang, s: LettersStatus, now: Date, zone: string | null): View {
  if (!s.hasTree) return { text: t(l, 'ltNoTree'), buttons: [[{ text: t(l, 'btnBack'), callbackData: 'how:back' }]] };   // the handlers show noTreeView (with the Mini App button) instead
  const lines = [t(l, 'ltHead'), ''];
  lines.push(s.state === 'none' ? t(l, 'ltStateNone') : s.state === 'waiting' ? fill(tn(l, 'ltStateWaiting', s.total), { n: s.total }) : s.state === 'openingDay' ? fill(tn(l, 'ltStateOpening', s.total), { n: s.total }) : fill(tn(l, 'ltStateOpened', s.total), { n: s.total, o: s.opened }));
  if ((s.state === 'none' || s.state === 'waiting') && s.opensAt) {
    const c = countdownParts(new Date(s.opensAt).getTime(), now.getTime());
    lines.push(fill(t(l, 'ltCountdown'), { cd: countdownText(l, c), date: dateIn(s.opensAt, zone) }));
  }
  const hint = s.latestHint ? hintOf(s.latestHint.letter, s.latestHint.words) : null;
  if (hint) lines.push(fill(t(l, 'ltHintLine'), { hint }));
  lines.push('', t(l, 'ltHowTo'), '', fill(tn(l, 'ltLeft', s.limits.remaining), { n: s.limits.remaining }));
  return { text: lines.join('\n'), buttons: homeButtons(l) };
}

/** What an item of a list adds to the message text, for the page budget (see pager.ts). */
const LINE_OVERHEAD = 120;
const pager = (l: Lang, key: 'in' | 's', page: number, pages: number): Button[] => pagerRow(l, page, pages, (p) => `lt:${key}:${p}`);

export function inboxView(l: Lang, all: InboxLetter[], zone: string | null, pageNo: number): View {
  const n = all.length;
  if (n === 0) return { text: `${fill(tn(l, 'ltInboxHead', 0), { n: 0 })}\n\n${t(l, 'ltInboxEmpty')}`, buttons: [backHome(l)] };
  // numbered in the order they were written (№1 = the oldest), newest first on screen
  const numbered = all.map((x, i) => ({ x, k: i + 1 })).reverse();
  const { items, page, pages } = paginate(numbered, pageNo, ({ x }) => LINE_OVERHEAD + (x.opened ? x.body.length : 0));
  const lines = [fill(tn(l, 'ltInboxHead', n), { n }), ''];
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
  const { items, page, pages } = paginate(all.map((x, i) => ({ x, k: all.length - i })), pageNo, () => LINE_OVERHEAD + PREVIEW_CHARS);   // newest first: the newest has the highest number
  const lines = [fill(t(l, 'ltSentHead'), { n: all.length }), ''];
  const dels: Button[] = [];
  for (const { x, k } of items) {
    const status = x.status === 'opened' ? t(l, x.openedByOwner ? 'ltStOwner' : 'ltStOpened') : fill(t(l, 'ltStSealed'), { date: dateIn(x.opensAt, zone) });
    lines.push(`№${k} → ${x.self ? t(l, 'ltSelfName') : x.recipientName ?? t(l, 'ltAnon')} · ${dateIn(x.createdAt, zone)}`, status, `«${clip(x.body, PREVIEW_CHARS)}»`, '');
    if (x.canDelete) dels.push({ text: fill(t(l, 'btnLtDelete'), { k }), callbackData: `lt:d:${x.id}:${page}` });
  }
  const pg = pager(l, 's', page, pages);
  return { text: lines.join('\n').trimEnd(), buttons: [...chunk(dels, 5), ...(pg.length ? [pg] : []), backHome(l)] };
}

/** Letters by link (migration 0046): the home of a person WITHOUT a tree (the tree owners reach the same views from the box). */
/** decision 79: write, my letters, the Mini App button to make a tree (the caller passes the open-button), back. */
export function linkHomeView(l: Lang, remaining: number, create: Button): View {
  return {
    text: fill(t(l, 'lkHome'), { left: fill(t(l, 'ltLeft'), { n: remaining }) }),
    buttons: [[{ text: t(l, 'btnLkWrite'), callbackData: 'lk:new' }], [{ text: t(l, 'btnGrNew'), callbackData: 'tb:k' }], [{ text: t(l, 'btnLkMineList'), callbackData: 'lk:l:0' }], [create], [{ text: t(l, 'btnBack'), callbackData: 'how:back' }]],
  };
}

/** The lists of link letters: what came to me (№1 = the first I took) and what I wrote, both newest first; one page shows PAGE_ROWS rows across both (pager.ts). */
export function linkListView(l: Lang, data: { received: LinkReceived[]; sent: LinkSent[] }, zone: string | null, pageNo: number, botLink: string): View {
  const { received, sent } = data;
  if (received.length === 0 && sent.length === 0) return { text: `${t(l, 'lkListHead')}\n\n${t(l, 'lkListEmpty')}`, buttons: [[{ text: t(l, 'btnLkNew'), callbackData: 'lk:new' }], [{ text: t(l, 'btnGrNew'), callbackData: 'tb:k' }], [{ text: t(l, 'btnBack'), callbackData: 'lt:home' }]] };
  // one list, one page counter: what came to me first (newest first), then what I wrote (newest first); 10 rows a page across both
  type Entry = { dir: 'in'; x: LinkReceived; k: number } | { dir: 'out'; x: LinkSent; k: number };
  const entries: Entry[] = [
    ...received.map((x, i): Entry => ({ dir: 'in', x, k: i + 1 })).reverse(),
    ...sent.map((x, i): Entry => ({ dir: 'out', x, k: sent.length - i })),
  ];
  const { items, page, pages } = paginate(entries, pageNo, (e) => LINE_OVERHEAD + (e.dir === 'in' && e.x.opened ? e.x.body.length : PREVIEW_CHARS));
  const rcv = { items: items.filter((e): e is Extract<Entry, { dir: 'in' }> => e.dir === 'in') };
  const snt = { items: items.filter((e): e is Extract<Entry, { dir: 'out' }> => e.dir === 'out') };
  const lines = [t(l, 'lkListHead'), ''];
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
  const nav = pagerRow(l, page, pages, (p) => `lk:l:${p}`);
  return { text: lines.join('\n').trimEnd(), buttons: [...rows, ...chunk(dels, 5), ...(nav.length ? [nav] : []), [{ text: t(l, 'btnLkNew'), callbackData: 'lk:new' }], [{ text: t(l, 'btnGrNew'), callbackData: 'tb:k' }], backHome(l)] };
}

/** "Who do you want to write to?": the friends who guessed (10 a page), then "to myself" and back. */
export function targetsView(l: Lang, targets: { treeId: string; name: string | null }[], pageNo: number): View {
  const { items, page, pages } = paginate(targets, pageNo);
  const rows: Button[][] = items.map((x) => [{ text: x.name ?? t(l, 'ltAnon'), callbackData: `lt:w:${x.treeId}` }]);
  const nav = pagerRow(l, page, pages, (p) => `lt:wp:${p}`);
  return { text: `${t(l, 'ltWhoHead')}${targets.length ? '' : `\n\n${t(l, 'ltWhoEmpty')}`}`, buttons: [...rows, ...(nav.length ? [nav] : []), [{ text: t(l, 'btnLtSelf'), callbackData: 'lt:w:self' }], backHome(l)] };
}
/** "Make a tree first": the person has no tree yet, so the box is closed; the button opens the Mini App. */
export function noTreeView(l: Lang, create: Button): View {
  return { text: t(l, 'ltNoTree'), buttons: [[create], [{ text: t(l, 'btnBack'), callbackData: 'how:back' }]] };
}
/** The chat copy of the Mini App gate (terms + privacy, then an age band), shown before a link letter is written or taken. `arg`: 'n' (new letter) or 'c:<code>' (the link being opened). null = nothing is missing. */
export function gateViewOf(l: Lang, g: { consented: boolean; band: string | null; ageOk: boolean }, arg: string, baseUrl: string): View | null {
  if (g.band !== null && !g.ageOk) return { text: `${t(l, 'uiUnder13Title')}\n\n${t(l, 'uiUnder13Body')}`, buttons: [[{ text: t(l, 'btnPrivacy'), url: `${baseUrl}/privacy/${l}` }]] };   // decision 55a: no screen without a button
  if (!g.consented) {
    return { text: t(l, 'gtConsent'), buttons: [[{ text: t(l, 'btnTerms'), url: `${baseUrl}/terms/${l}` }, { text: t(l, 'btnPrivacy'), url: `${baseUrl}/privacy/${l}` }], [{ text: t(l, 'btnConsentOk'), callbackData: `gt:ok:${arg}` }]] };
  }
  if (g.band === null) {
    const b = (k: 'uiAgeU13' | 'uiAge13' | 'uiAge16' | 'uiAge18', band: string): Button => ({ text: t(l, k), callbackData: `gt:a:${band}:${arg}` });
    return { text: `${t(l, 'uiAgeTitle')}\n${t(l, 'uiAgeHint')}`, buttons: [[b('uiAgeU13', 'under13')], [b('uiAge13', '13_15'), b('uiAge16', '16_17')], [b('uiAge18', '18plus')]] };
  }
  return null;
}
/** "Write to <name>" (or to yourself): the step that waits for the text of the letter. */
export function askView(l: Lang, o: { self: boolean; name: string; left: number; selfOpens: string | Date; zone: string | null }): View {
  const left = fill(tn(l, 'ltLeft', o.left), { n: o.left });
  const text = o.self ? fill(t(l, 'ltAskSelf'), { date: dateIn(o.selfOpens, o.zone), left }) : fill(t(l, 'ltAsk'), { name: o.name, nameGa: l === 'uz' ? uzDative(o.name) : o.name, left });
  return { text, buttons: [[{ text: t(l, 'btnLtCancel'), callbackData: 'lt:x' }]] };
}
/** The typed letter, shown back with "Muhrlash" / "Bekor qilish". */
export function previewView(l: Lang, text: string, name: string): View {
  return { text: fill(t(l, 'ltPreview'), { text: clip(text, LETTER_MAX_CHARS), name, nameGa: l === 'uz' ? uzDative(name) : name }), buttons: [[{ text: t(l, 'btnLtSeal'), callbackData: 'lt:seal' }, { text: t(l, 'btnLtCancel'), callbackData: 'lt:x' }]] };
}
/** The letter is sealed: when it opens and how many are left today. */
export function sealedView(l: Lang, opensAt: string | Date, zone: string | null, remaining: number): View {
  return { text: `${fill(t(l, 'ltSealed'), { date: dateIn(opensAt, zone) })}\n\n${fill(tn(l, 'ltLeft', remaining), { n: remaining })}`, buttons: [[{ text: t(l, 'btnLtWrite'), callbackData: 'lt:w' }], backHome(l)] };
}

/** The numbers of letters in the inbox, as the lists show them (№1 = the oldest). */
const numberOf = (all: { id: number }[], id: number): number => all.findIndex((x) => x.id === id) + 1;

/** Wires the box into the bot; returns the entry point for /maktub and the menu button (`edit`: rewrite the pressed message instead of sending a new one). */
export function registerLetters(bot: Bot, d: LettersDeps): { open: (ctx: Context, edit: boolean) => Promise<void>; claim: (ctx: Context, code: string) => Promise<void>; greeting: (ctx: Context) => Promise<void> } {
  const uidOf = (ctx: Context): number => ctx.from!.id;
  const zone = (ctx: Context) => d.zoneOf(ctx).catch(() => null);

  /** Puts a view on the pressed message (or a new one when it cannot be edited). */
  const show = async (ctx: Context, v: View, edit = true) => {
    if (edit && ctx.callbackQuery?.message && (await d.editHere(ctx, v.text, v.buttons))) return;
    await d.reply(ctx, v.text, v.buttons);
  };
  const noTree = (ctx: Context, l: Lang): View => noTreeView(l, d.open(ctx, t(l, 'btnCreate')));
  /** decision 55b: a button that cannot be served (the draft is gone, the letter is not there any more): the old message becomes one short line and "Ochish" */
  const stale = (ctx: Context, l: Lang) => show(ctx, { text: t(l, 'uiStaleButton'), buttons: [[d.open(ctx, t(l, 'btnOpen'))]] });

  /** The status message: /maktub, the menu button and "Orqaga" from the lists. */
  const home = async (ctx: Context, edit: boolean) => {
    const l = d.langOf(ctx);
    let v: View;
    try {
      const s = await d.api.status(uidOf(ctx));
      v = s.hasTree ? homeView(l, s, d.now(), await zone(ctx)) : linkHomeView(l, s.limits.remaining, d.open(ctx, t(l, 'btnMakeTree')));
    } catch (e) {
      v = e instanceof LettersError && e.code === 'NO_ACCOUNT' ? linkHomeView(l, LETTER_LIMITS.daily, d.open(ctx, t(l, 'btnMakeTree'))) :{ text: t(l, 'tempError'), buttons: [[{ text: t(l, 'btnBack'), callbackData: 'how:back' }]] };
    }
    await show(ctx, v, edit);
  };
  const profileOf = (ctx: Context): LinkProfile => ({ firstName: ctx.from?.first_name ?? '', username: ctx.from?.username });
  const linkErr = (l: Lang, e: unknown): string => {
    const code = e instanceof LettersError ? e.code : '';
    return code === 'MAINTENANCE' ? t(l, 'errMaintenance') : code === 'FEATURE_PAUSED' ? t(l, 'errFeatureOff') : code === 'LINK_TAKEN' ? t(l, 'errLinkTaken') : code === 'OWN_LINK' ? t(l, 'errOwnLink') : code === 'LINK_EXPIRED' ? t(l, 'errExpired') : code === 'LINK_NOT_FOUND' ? t(l, 'errNotFound')
      : code === 'BLOCKED' ? t(l, 'errLetterBlocked') : code === 'LINK_PENDING_LIMIT' ? t(l, 'errLinkPending') : code === 'INSUFFICIENT_POINTS' ? t(l, 'ltNoPoints') : t(l, 'tempError');
  };
  const gateView = (l: Lang, g: { consented: boolean; band: string | null; ageOk: boolean }, arg: string): View | null => gateViewOf(l, g, arg, d.baseUrl);
  const GATE_CODES = ['CONSENT_REQUIRED', 'AGE_REQUIRED', 'AGE_RESTRICTED'];
  /** The first step of the gate for this person, or null when nothing is missing. */
  const gateFor = async (ctx: Context, arg: string): Promise<View | null> => gateView(d.langOf(ctx), await d.api.gate(uidOf(ctx), profileOf(ctx)), arg);
  /** idea 15: the deep link ?start=tabrik: the kind picker as a new message (the same gate and screen as the tb:k button) */
  const greeting = async (ctx: Context) => {
    const l = d.langOf(ctx);
    const cancel: Button[] = [{ text: t(l, 'btnLtCancel'), callbackData: 'lt:x' }];
    const gv = await gateFor(ctx, 'gr');
    if (gv) return show(ctx, gv, false);
    await show(ctx, { text: t(l, 'grKindAsk'), buttons: [...kindButtons(l), cancel] }, false);
  };
  const linkList = async (ctx: Context, page: number, toast?: string) => {
    const l = d.langOf(ctx);
    await show(ctx, linkListView(l, await d.api.linkList(uidOf(ctx)), await zone(ctx), page, d.botLink));
    return toast;
  };
  const failText = (l: Lang, e: unknown): string => (e instanceof LettersError && e.code === 'MAINTENANCE' ? t(l, 'errMaintenance') : e instanceof LettersError && e.code === 'FEATURE_PAUSED' ? t(l, 'errFeatureOff') : e instanceof LettersError && e.code === 'INSUFFICIENT_POINTS' ? t(l, 'ltNoPoints') : e instanceof LettersError && e.code === 'ALREADY_OPEN' ? t(l, 'errAlreadyOpen') : e instanceof LettersError && e.code === 'NOTHING_TO_OPEN' ? t(l, 'errNothingToOpen') : e instanceof LettersError && e.code === 'SELF_SEALED' ? t(l, 'errSelfSealed') : t(l, 'tempError'));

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
          if (!k) { await stale(ctx, l); break; }   // the letter is not in the box any more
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
          if (!all.some((x) => x.id === Number(a))) { await stale(ctx, l); break; }
          const k = all.length - all.findIndex((x) => x.id === Number(a));
          await show(ctx, { text: fill(t(l, 'ltDeleteAsk'), { k }), buttons: [[{ text: t(l, 'btnLtDeleteYes'), callbackData: `lt:dy:${a}:${b}` }, { text: t(l, 'btnLtCancel'), callbackData: `lt:s:${b}` }]] });
          break;
        }
        case 'dy': { await d.api.remove(uid, Number(a)); toast = await sent(ctx, Number(b) || 0, t(l, 'ltDeleted')); break; }
        case 'wp':   // a page of the "who to write to" list
        case 'w': {   // who do we write to / the chosen recipient
          if (a === undefined || op === 'wp') {
            const [{ targets }, s] = await Promise.all([d.api.targets(uid), d.api.status(uid)]);
            if (!s.hasTree) { await show(ctx, noTree(ctx, l)); break; }
            await show(ctx, targetsView(l, targets, op === 'wp' ? Number(a) || 0 : 0));
            break;
          }
          const s = await d.api.status(uid);
          if (s.limits.remaining <= 0) { await show(ctx, { text: fill(t(l, 'ltLimitDay'), { n: s.limits.dailyLimit, when: whenIn(s.limits.resetsAt, await zone(ctx)) }), buttons: [backHome(l)] }); break; }
          const self = a === 'self';
          let name = t(l, 'ltSelfName');
          if (!self) name = (await d.api.targets(uid)).targets.find((x) => x.treeId === a)?.name ?? t(l, 'ltAnon');
          await d.drafts.begin(uid, self ? 'self' : a!, name);
          await show(ctx, askView(l, { self, name, left: s.limits.remaining, selfOpens: s.selfOpensAt ?? d.now(), zone: await zone(ctx) }));
          break;
        }
        case 'x': { await d.drafts.clear(uid); await show(ctx, { text: t(l, 'ltCancelled'), buttons: [backHome(l)] }); break; }
        case 'seal': {
          const dr = await d.drafts.get(uid);
          if (!dr?.text) { await stale(ctx, l); break; }
          await seal(ctx, l, uid, dr as { target: string; name: string; text: string });
          break;
        }
        default: break;
      }
    } catch (e) {
      if (e instanceof LettersError && e.code === 'NOT_FOUND') await stale(ctx, l).catch(() => {});   // the letter is gone: the old message says so (decision 55b)
      else toast = failText(l, e);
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
          if (dr?.target !== 'link' || !dr.text) { await stale(ctx, l); break; }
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
          if (!k) { await stale(ctx, l); break; }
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
          if (i < 0) { await stale(ctx, l); break; }
          await show(ctx, { text: fill(t(l, 'ltDeleteAsk'), { k: sent.length - i }), buttons: [[{ text: t(l, 'btnLtDeleteYes'), callbackData: `lk:dy:${a}:${b}` }, { text: t(l, 'btnLtCancel'), callbackData: `lk:l:${b}` }]] });
          break;
        }
        case 'dy': { await d.api.linkDelete(uid, Number(a)); toast = await linkList(ctx, Number(b) || 0, t(l, 'ltDeleted')); break; }
        default: break;
      }
    } catch (e) {
      if (e instanceof LettersError && e.code === 'NOT_FOUND') await stale(ctx, l).catch(() => {});
      else toast = linkErr(l, e);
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
      if (r.greeting) {   // a greeting (ideas 16-18): the envelope, the date, and the reminder for the recipient
        const g = r.greeting;
        const z0 = await zone(ctx);
        const reminderBtn: Button[] = g.opensNow || g.reminderRequested ? [] : [{ text: t(l, 'grRemind'), callbackData: `tb:rm:${r.id}` }];
        let body = envelopeText(l, { name: g.name ?? '', sender: g.sender });
        if (g.opensNow) {
          const mine = (await d.api.linkList(uid).catch(() => null))?.received.find((x) => x.id === r.id);
          body = `${fillNamed(t(l, 'grOpened'), { sender: g.sender })}\n\n${mine && mine.opened ? mine.body : ''}`;
          const look = isGreetingLook(g.look) ? g.look : 'night';   // the picture the sender chose; an old greeting is the night one
          if (d.looks && ctx.chat) await d.looks.send(ctx.chat.id, look, '').catch(() => {});
        } else {
          body += `\n\n${fillNamed(t(l, 'grSealed'), { cd: countdownText(l, countdownParts(new Date(r.opensAt).getTime(), Date.now())) })}`;
        }
        await d.reply(ctx, body.trim(), [...(reminderBtn.length ? [reminderBtn] : []), [{ text: t(l, 'grAgain'), callbackData: 'tb:k' }], [d.open(ctx, t(l, 'btnCreate'))]]);
        return;
      }
      const k = (await d.api.linkList(uid).catch(() => null))?.received.findIndex((x) => x.id === r.id) ?? -1;
      const z = await zone(ctx);
      await d.reply(ctx, fill(t(l, r.status === 'claimed' ? 'lkClaimed' : 'lkClaimedAgain'), { date: dateIn(r.opensAt, z), tz: z ?? DEFAULT_ZONE }),
        [[{ text: t(l, 'btnLkReply'), callbackData: 'lk:new' }], [d.open(ctx, t(l, 'btnCreate'))], [{ text: t(l, 'btnLkMine'), callbackData: 'lk:l:0' }, { text: fill(t(l, 'btnLkReport'), { k: k < 0 ? r.id : k + 1 }), callbackData: `lk:r:${r.id}:0` }]]);
    } catch (e) {
      if (e instanceof LettersError && GATE_CODES.includes(e.code)) {
        const gv = await gateFor(ctx, `c:${code}`).catch(() => null);
        if (gv) { await d.reply(ctx, gv.text, gv.buttons); return; }
      }
      await d.reply(ctx, linkErr(l, e), [[d.open(ctx, t(l, 'btnOpen'))]]);   // decision 55a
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
          await show(ctx, { text: `${t(l, 'uiUnder13Title')}\n\n${t(l, 'uiUnder13Body')}`, buttons: [[{ text: t(l, 'btnPrivacy'), url: `${d.baseUrl}/privacy/${l}` }]] });   // decision 55a
          return;
        }
      } else return;
      const next = await gateFor(ctx, arg);
      if (next) { await show(ctx, next); return; }
      if (arg.startsWith('c:')) { await show(ctx, { text: t(l, 'gtDone'), buttons: [[{ text: t(l, 'btnLkMine'), callbackData: 'lk:l:0' }]] }); await claim(ctx, arg.slice(2)); }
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
      await show(ctx, sealedView(l, r.opensAt, z, r.remaining));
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
  /** Greetings (ideas 16-18): kind -> name -> text -> when -> the link. The draft holds the step: target 'greet:<kind>' (text = the chosen wish),
   *  'greetname:<kind>' (the typed name), 'greetown:<kind>' (the person's own text). */
  const whenView = (l: Lang, kind: GreetingKindId, look?: GreetingLook) => {
    const suffix = look ? `:${look}` : '';
    return {
      text: t(l, 'grWhenAsk'),
      buttons: [[{ text: t(l, 'grWhenNy'), callbackData: `tb:w:${kind}:ny${suffix}` }], [{ text: t(l, 'grWhenNow'), callbackData: `tb:w:${kind}:now${suffix}` }], [{ text: t(l, 'btnLtCancel'), callbackData: 'lt:x' }]],
    };
  };
  /** the look step (behind the greeting_look switch): three looks, then the when-step carries the chosen one */
  // the three looks numbered in the album's order: the question lists them, the buttons carry the same numbers
  const lookView = (l: Lang, kind: GreetingKindId) => {
    const names = GREETING_LOOKS.map((look) => t(l, `grLook_${look}`));
    return {
      text: [t(l, 'grLookAsk'), ...names.map((n, i) => `${i + 1}) ${n}`)].join('\n'),
      buttons: [GREETING_LOOKS.map((look, i) => ({ text: `${i + 1} · ${names[i]}`, callbackData: `tb:l:${kind}:${look}` })), [{ text: t(l, 'btnLtCancel'), callbackData: 'lt:x' }]],
    };
  };
  /** after the text: the look step when its switch is on, else straight to the when-step (the default look). A switch that cannot be read counts as off. */
  const afterText = async (ctx: Context, l: Lang, uid: number, kind: GreetingKindId) => {
    const on = await d.api.greetingLookOn(uid).catch(() => false);
    if (!on) return show(ctx, whenView(l, kind));
    await previews(ctx, l);
    return d.reply(ctx, lookView(l, kind).text, lookView(l, kind).buttons);
  };
  /** the three pictures of the look step, each with its name (the chat shows them before the question) */
  const previews = async (ctx: Context, l: Lang) => {
    if (!d.looks || !ctx.chat) return;
    await d.looks.album(ctx.chat.id, GREETING_LOOKS.map((look) => ({ look, caption: t(l, `grLook_${look}`) }))).catch(() => {});
  };
  bot.callbackQuery(/^tb:/, async (ctx) => {
    const l = d.langOf(ctx);
    const uid = uidOf(ctx);
    const [, op, a = '', b = '', c = ''] = ctx.callbackQuery.data.split(':');   // tb:<op>:<kind>:<arg>[:<look>]
    const cancel: Button[] = [{ text: t(l, 'btnLtCancel'), callbackData: 'lt:x' }];
    let toast: string | undefined;
    try {
      if (!ctx.callbackQuery.message || !d.isPrivate(ctx)) return;
      switch (op) {
        case 'k': {
          const gv = await gateFor(ctx, 'gr');
          if (gv) { await show(ctx, gv); break; }
          await show(ctx, { text: t(l, 'grKindAsk'), buttons: [...kindButtons(l), cancel] });
          break;
        }
        case 'n': {   // the kind is chosen: the name, pre-filled and editable
          if (!isGreetingKind(a)) return stale(ctx, l);
          const name = defaultName(l, a);
          await d.drafts.begin(uid, `greet:${a}`, name);
          await show(ctx, { text: fillNamed(t(l, 'grNameAsk'), { name }), buttons: [[{ text: t(l, 'grNameKeep'), callbackData: `tb:t:${a}` }], [{ text: t(l, 'grNameEdit'), callbackData: `tb:e:${a}` }], cancel] });
          break;
        }
        case 'e': {   // a typed name: the next text message is the name
          if (!isGreetingKind(a)) return stale(ctx, l);
          await d.drafts.begin(uid, `greetname:${a}`, '');
          await show(ctx, { text: t(l, 'grNameType'), buttons: [cancel] });
          break;
        }
        case 't': {   // the name is kept: the three ready texts
          if (!isGreetingKind(a)) return stale(ctx, l);
          await show(ctx, { ...textsView(l, a), buttons: [...textsView(l, a).buttons, cancel] });
          break;
        }
        case 'x': {   // one of the three ready texts: the when-step
          const dr = await d.drafts.get(uid);
          const txt = isGreetingKind(a) ? readyTexts(l, a)[Number(b)] : undefined;
          if (!isGreetingKind(a) || !txt) return stale(ctx, l);
          await d.drafts.begin(uid, `greet:${a}`, dr?.name ?? defaultName(l, a));
          await d.drafts.setText(uid, txt);
          await afterText(ctx, l, uid, a);
          break;
        }
        case 'l': {   // the look is chosen: the when-step, which keeps it
          if (!isGreetingKind(a) || !isGreetingLook(b)) return stale(ctx, l);
          await show(ctx, whenView(l, a, b));
          break;
        }
        case 'own': {   // the sender writes the text: the next text message is it
          if (!isGreetingKind(a)) return stale(ctx, l);
          const dr = await d.drafts.get(uid);
          await d.drafts.begin(uid, `greetown:${a}`, dr?.name ?? defaultName(l, a));
          await show(ctx, { text: t(l, 'grOwnAsk'), buttons: [cancel] });
          break;
        }
        case 'w': {   // now or the New Year: the greeting is created and its link is shown
          const dr = await d.drafts.get(uid);
          const kind = dr?.target.startsWith('greet:') ? dr.target.slice(6) : '';
          if (!isGreetingKind(kind) || !dr?.text) return stale(ctx, l);
          try {
            const look = isGreetingLook(c) ? c : undefined;   // no look chosen (switch off, or a button of the old step): the default look
          const r = await d.api.linkCreate(uid, dr.text, false, profileOf(ctx), greetingOf(kind, dr.name, b === 'now', look));
            await d.drafts.clear(uid);
            const link = `${d.botLink}?start=mk_${r.code}`;
            await show(ctx, {
              text: fillNamed(t(l, 'grReady'), { when: whenLine(l, b === 'now'), link }) + `\n${link}`,
              buttons: [[{ text: t(l, 'btnLkShare'), url: `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(t(l, 'lkShareText'))}` }], [{ text: t(l, 'grAgain'), callbackData: 'tb:k' }], [{ text: t(l, 'btnLkMine'), callbackData: 'lk:l:0' }], backHome(l)],
            });
          } catch (e) {
            await show(ctx, { text: linkErr(l, e), buttons: [backHome(l)] });
          }
          break;
        }
        case 'rm': {   // the recipient's reminder on a sealed greeting
          const r = await d.api.greetingReminder(uid, Number(a));
          if (r.ok) toast = t(l, 'grRemindDone');
          else toast = t(l, 'tempError');
          break;
        }
        default: return stale(ctx, l);
      }
    } catch {
      toast = t(l, 'tempError');
    } finally {
      if (toast) await ctx.answerCallbackQuery({ text: toast }).catch(() => undefined);
      else await ctx.answerCallbackQuery().catch(() => undefined);
    }
  });

  bot.on('message:text', async (ctx, next) => {
    if (!d.isPrivate(ctx) || ctx.message.text.startsWith('/')) return next();
    const dr = await d.drafts.get(ctx.from.id).catch(() => null);
    if (!dr) return next();
    const l = d.langOf(ctx);
    const text = ctx.message.text.trim();
    if (dr.target.startsWith('greetname:')) {   // a typed name (ideas 16-18): the same rule as the card's name
      const kind = dr.target.slice('greetname:'.length);
      const nm = cardName(text);
      if (!nm.ok || !isGreetingKind(kind)) return d.reply(ctx, t(l, 'grNameBad'), cancelRow(l));
      await d.drafts.begin(ctx.from.id, `greet:${kind}`, nm.name);
      const tv = textsView(l, kind);
      return d.reply(ctx, tv.text, [...tv.buttons, [{ text: t(l, 'btnLtCancel'), callbackData: 'lt:x' }]]);
    }
    if (dr.target.startsWith('greetown:')) {   // the sender's own greeting text: the same rules as a link letter
      const kind = dr.target.slice('greetown:'.length);
      const problem = linkLetterProblem(text);
      if (problem || !isGreetingKind(kind)) return d.reply(ctx, t(l, problem === 'TOO_SHORT' ? 'lkTooShort' : problem === 'TOO_LONG' ? 'lkTooLong' : 'lkHasLink'), cancelRow(l));
      await d.drafts.begin(ctx.from.id, `greet:${kind}`, dr.name);
      await d.drafts.setText(ctx.from.id, text);
      const on = await d.api.greetingLookOn(ctx.from.id).catch(() => false);
      if (!on) { const wv = whenView(l, kind); return d.reply(ctx, wv.text, wv.buttons); }
      await previews(ctx, l);
      const lv = lookView(l, kind);
      return d.reply(ctx, lv.text, lv.buttons);
    }
    if (dr.target === 'link') {   // letter by link: the text is checked here for a friendly answer; the API checks again
      const problem = linkLetterProblem(text);
      if (problem) return d.reply(ctx, t(l, problem === 'TOO_SHORT' ? 'lkTooShort' : problem === 'TOO_LONG' ? 'lkTooLong' : 'lkHasLink'), cancelRow(l));
      await d.drafts.setText(ctx.from.id, text);
      return d.reply(ctx, fill(t(l, 'lkPickName'), { text: clip(text, LETTER_MAX_CHARS) }), [[{ text: t(l, 'btnLkName'), callbackData: 'lk:go:1' }, { text: t(l, 'btnLkAnon'), callbackData: 'lk:go:0' }], [{ text: t(l, 'btnLtCancel'), callbackData: 'lt:x' }]]);
    }
    if ([...text].length > LETTER_MAX_CHARS) return d.reply(ctx, t(l, 'ltTooLong'), cancelRow(l));
    await d.drafts.setText(ctx.from.id, text);
    const pv = previewView(l, text, dr.name);
    await d.reply(ctx, pv.text, pv.buttons);
  });

  return { open: home, claim, greeting };
}
