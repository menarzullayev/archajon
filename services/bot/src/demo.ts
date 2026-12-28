// Decision 49: the admin's /demo. First a menu of sections; a pressed section sends, one after another, every reply state of it (each after a one-line header
// "▫️ <Section> · <state>"), built through the SAME functions the real handlers use, with their real buttons. Nothing is written anywhere: the points screens run on a
// stub port, the notifications are only rendered, and every message goes to the admin's own chat.
import type { Bot, Context } from 'grammy';
import { CARD_DESIGNS, POINT_PACKS, ct, ct64 } from '@archajon/shared';
import { adminButtons, fill, formatDailyReport, kv, withFooter } from './admin.js';
import { cardKeyboards, cardPaidNotice } from './card.js';
import { t, type Key, type Lang } from './i18n.js';
import { askView, gateViewOf, homeView, inboxView, linkHomeView, linkListView, noTreeView, previewView, sealedView, sentView, targetsView } from './letters.js';
import { render, type QueuedNotification } from './notifier.js';
import type { Button, InboxLetter, LettersStatus, LinkReceived, LinkSent, PointsPort, SentLetter, TreeSummary } from './ports.js';
import { pointsScreens } from './points.js';
import { views, type OpenFn, type View } from './views.js';

export const DEMO_SECTIONS = ['start', 'how', 'lang', 'letters', 'points', 'group', 'card', 'notify', 'admin', 'errors'] as const;
export type DemoSectionId = (typeof DEMO_SECTIONS)[number];
const TITLE: Record<DemoSectionId, Key> = {
  start: 'demoSecStart', how: 'demoSecHow', lang: 'demoSecLang', letters: 'demoSecLetters', points: 'demoSecPoints', group: 'demoSecGroup', card: 'demoSecCard', notify: 'demoSecNotify', admin: 'demoSecAdmin', errors: 'demoSecErrors',
};

/** A made-up state of the person for the first message (what the API would have said about them). */
export interface StartSample {
  tree: Pick<TreeSummary, 'guessCount' | 'top' | 'next'> | null; exists: boolean;
  /** decisions 56: questions answered of the unfinished tree */ draftAnswered?: number | null | undefined; players: number | null; days: number | null;
}

export interface DemoDeps {
  ownerId: number;
  langOf: (ctx: Context) => Lang;
  send: (chatId: number, text: string, buttons?: Button[][]) => Promise<void>;
  answer: (callbackId: string, text?: string) => Promise<void>;
  baseUrl: string;
  botLink: string;
  app: (param?: string) => string;
  /** "Open the Mini App" for a private chat (true) or a group (false) */
  openIn: (priv: boolean) => OpenFn;
  /** the first message's builder with a made-up person (no API call) */
  startView: (ctx: Context, l: Lang, sample: StartSample) => Promise<{ text: string; buttons: Button[][]; howMain: Button }>;
  langList: (l: Lang, onStart: boolean) => Button[][];
  now: () => Date;
  aiWish: boolean;
  portrait: boolean;
  /** pause between two messages (Telegram's per-chat pace); default 150 ms */
  pauseMs?: number;
}

export interface DemoState { id: string; build: () => View | Promise<View> }
type Catalog = Record<DemoSectionId, DemoState[]>;

// ---- the sample data ----
const TREE_ID = '3f2b8c1e-5a47-4d0e-9b6a-1c2d3e4f5a6b';
const TOKEN = '00000000-0000-4000-8000-000000000000';   // a token the API does not know: pressing "confirm" on a demo message does nothing
/** The id on the admin demo rows: 10 digits (the buttons' pattern allows that much), far above any real row, so a button pressed by mistake finds nothing. */
const SAMPLE_ID = 2_147_483_000;
const ZONE = 'Asia/Tashkent';
const lettersStatus = (state: LettersStatus['state'], total: number, opened: number): LettersStatus => ({
  hasTree: true, state, total, opened, closed: total - opened, treeId: TREE_ID, opensAt: '2027-01-01T00:00:00+05:00', selfOpensAt: '2028-01-01T00:00:00+05:00',
  latestHint: total ? { letter: 'A', words: ['salom', 'archa'] } : null, limits: { dailyLimit: 20, usedToday: 3, remaining: 17, perTree: 3, resetsAt: '2026-12-21T00:00:00+05:00', pro: false },
});
const INBOX: InboxLetter[] = [
  { id: 1, opened: true, body: 'Yangi yil muborak!', authorName: 'Ali', hintLetter: 'A', createdAt: '2026-12-10T10:00:00+05:00', self: false, blocked: false },
  { id: 2, opened: false, hintLetter: 'S', hintWords: ['archa'], createdAt: '2026-12-11T10:00:00+05:00', opensAt: '2027-01-01T00:00:00+05:00', self: false, blocked: false },
  { id: 3, opened: true, body: '…', authorName: null, hintLetter: null, createdAt: '2026-12-12T10:00:00+05:00', self: false, blocked: true },
  { id: 4, opened: false, hintLetter: null, hintWords: [], createdAt: '2026-12-13T10:00:00+05:00', opensAt: '2028-01-01T00:00:00+05:00', self: true, blocked: false },
];
/** 23 letters / 23 friends: three pages of the chat lists (decision 55c); ids far above any real row */
const MANY_INBOX: InboxLetter[] = Array.from({ length: 23 }, (_v, i) => ({ ...INBOX[i % INBOX.length]!, id: 2_147_000_000 + i, self: false }) as InboxLetter);
const MANY_TARGETS = Array.from({ length: 23 }, (_v, i) => ({ treeId: TREE_ID, name: ['Ali', 'Vali', 'Madina', null][i % 4] ?? null }));
const SENT: SentLetter[] = [
  { id: 11, treeId: TREE_ID, recipientName: 'Vali', self: false, body: 'Yangi yilda omad!', createdAt: '2026-12-10T10:00:00+05:00', opensAt: '2027-01-01T00:00:00+05:00', status: 'sealed', openedByOwner: false, canDelete: true },
  { id: 12, treeId: TREE_ID, recipientName: null, self: true, body: 'Kelasi yilga xat', createdAt: '2026-12-09T10:00:00+05:00', opensAt: '2028-01-01T00:00:00+05:00', status: 'opened', openedByOwner: true, canDelete: false },
];
const MANY_SENT: SentLetter[] = Array.from({ length: 23 }, (_v, i) => ({ ...SENT[i % SENT.length]!, id: 2_147_000_000 + i }));
const LINK_RECEIVED: LinkReceived[] = [
  { id: 21, opened: true, body: 'Salom!', authorName: 'Ali', claimedAt: '2026-12-10T10:00:00+05:00', blocked: false },
  { id: 22, opened: false, hintLetter: 'S', hintWords: [], claimedAt: '2026-12-11T10:00:00+05:00', opensAt: '2027-01-01T00:00:00+05:00', blocked: false },
];
const LINK_SENT: LinkSent[] = [
  { id: 31, code: 'AbCdEfGhIjKlMnOp', body: 'Havola orqali xat', anonymous: true, createdAt: '2026-12-10T10:00:00+05:00', opensAt: null, expiresAt: '2026-12-27T10:00:00+05:00', status: 'waiting', canDelete: true },
  { id: 32, code: 'QrStUvWxYzAbCdEf', body: 'Ochilgan xat', anonymous: false, createdAt: '2026-12-01T10:00:00+05:00', opensAt: '2027-01-01T00:00:00+05:00', expiresAt: '2026-12-17T10:00:00+05:00', status: 'sealed', canDelete: false },
];
const REPORT = {
  users: { total: 120, h24: 14 }, trees: { total: 80, h24: 9 }, guesses: { total: 300, h24: 41 }, active: { total: 70, h24: 33, twoDays: 21 },
  wishes: { written: 50, written24: 6, pending: 44, opened: 6, pushSent: 5, pushWaiting: 1, pushFailed: 0 }, errors: { failedSchedules: 1, notificationsFailed24h: 2 },
  money: { recent: { count: 3, stars: 57 }, total: { count: 8, stars: 190 }, refunds: { count: 1, stars: 19 }, refundRequests: 2 },
  sources: [{ source: 'sample', users: 30, users24: 5, trees: 20, guesses: 90, purchases: 2 }],
};

/** One sample of every notification kind (and of the variants that read differently): `render` turns each into the real push. A test keeps the kinds in step with NOTIFICATION_KINDS. */
export const DEMO_NOTES: { id: string; kind: string; payload?: Record<string, unknown> }[] = [
  { id: 'moderation-restricted', kind: 'moderation_action', payload: { kind: 'ban', actionId: 1 } },
  { id: 'moderation-relief', kind: 'moderation_action', payload: { kind: 'unban' } },
  { id: 'appeal-accepted', kind: 'moderation_appeal', payload: { accepted: true } },
  { id: 'appeal-rejected', kind: 'moderation_appeal', payload: { accepted: false } },
  { id: 'export-ready', kind: 'export_ready' },
  { id: 'export-failed', kind: 'export_failed' },
  { id: 'refund-rejected', kind: 'refund_rejected' },
  { id: 'payment-refunded', kind: 'payment_refunded' },
  { id: 'gift-claimed', kind: 'gift_claimed' },
  { id: 'gift-refunded', kind: 'gift_refunded', payload: { amount: 5 } },
  { id: 'gift-received', kind: 'gift_received', payload: { treeId: TREE_ID, giftId: 'candy', orderId: TOKEN } },
  { id: 'gift-received-old-push', kind: 'gift_received', payload: { treeId: TREE_ID, giftId: 'candy' } },
  { id: 'santa-drawn', kind: 'santa_drawn', payload: { roomId: TREE_ID, round: 1 } },
  { id: 'santa-revealed', kind: 'santa_revealed', payload: { roomId: TREE_ID } },
  { id: 'gift-reply', kind: 'gift_reply', payload: { giftId: 'candy', body: 'Rahmat, juda yoqdi!' } },
  { id: 'guess-received', kind: 'guess_received' },
  { id: 'guess-digest', kind: 'guess_digest', payload: { count: 5 } },
  { id: 'result-picture', kind: 'result_picture', payload: { jobId: TREE_ID } },
  { id: 'portrait-ready', kind: 'portrait_ready', payload: { treeId: TREE_ID } },
  { id: 'your-turn', kind: 'your_turn', payload: { treeId: TREE_ID, name: 'Dilshod' } },
  { id: 'broadcast', kind: 'broadcast', payload: { text: 'Yangi yil muborak!' } },
  { id: 'admin-limit-alert', kind: 'admin_alert', payload: { code: 'limit_hit', action: 'users.ban', actor: 'sample', limit: '5/h' } },
  { id: 'letter-received', kind: 'letter_received', payload: { hint: 'A' } },
  { id: 'letter-received-hidden', kind: 'letter_received' },
  { id: 'letters-opened', kind: 'letters_opened', payload: { count: 3 } },
  { id: 'link-letter-claimed', kind: 'link_letter_claimed' },
  { id: 'compat-joined', kind: 'compat_joined', payload: { id: '0f0e0d0c-0b0a-4908-8706-050403020100' } },
  { id: 'compat-done', kind: 'compat_done', payload: { id: '0f0e0d0c-0b0a-4908-8706-050403020100', score: 80 } },
  { id: 'secret-revealed', kind: 'secret_revealed', payload: { id: '0f0e0d0c-0b0a-4908-8706-050403020100', chatId: -1001234567890, name: 'Ali' } },
  { id: 'link-letter-opened-reader', kind: 'link_letter_opened', payload: { role: 'reader' } },
  { id: 'link-letter-opened-author', kind: 'link_letter_opened', payload: { role: 'author' } },
  { id: 'archa-reminder-draft', kind: 'archa_reminder', payload: { draft: true } },
  { id: 'archa-reminder-tree', kind: 'archa_reminder', payload: { draft: false, treeId: '00000000-0000-4000-8000-000000000000' } },
  { id: 'job-done', kind: 'job_done', payload: { ok: true } },
  { id: 'job-failed', kind: 'job_done', payload: { ok: false } },
];

/** What the points screens see in /demo: made-up numbers, no call anywhere, no money moves. */
export function demoPoints(balance: number, link: string): PointsPort {
  const rows = Array.from({ length: 10 }, (_v, i) => ({ rank: 11 + i, name: ['Ali', 'Vali', 'Sami', 'Dilnoza', 'Aziza'][i % 5]!, score: 30 - i, mine: i === 1 }));
  return {
    home: async () => ({ balance, referral: { count: 3, points: 3 }, pro: { active: false, until: null } }),
    spend: async () => ({ charged: 60, balance: Math.max(0, balance - 60), duplicate: false, proUntil: '2027-01-15T00:00:00.000Z' }),
    invoice: async (_u, packId) => ({ link, stars: POINT_PACKS.find((p) => p.id === packId)?.stars ?? 0, points: POINT_PACKS.find((p) => p.id === packId)?.points ?? 0 }),
    gift: async () => ({ code: 'DemoGift0001', expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(), balance, duplicate: false }),
    claimGift: async () => ({ amount: 5, balance, duplicate: false }),
    giftInfo: async () => ({ amount: 5, status: 'open' as const, expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(), fromUserId: 1, toUserId: null }),
    rating: async (_u, kind, page) => ({ day: '2026-12-20', kind, page, pages: 3, total: 27, rows: kind === 'invites' ? [] : rows, me: kind === 'invites' ? null : { rank: 12, score: 29 } }),
  };
}

const adminSay = (footer: Button, text: string, buttons?: Button[][]): View => ({ text, buttons: withFooter(buttons, footer) });

/** The "tree with answers" sample of decision 58 (best friend, next level); the test builds the same tree on the fake API to prove demo = real. */
export const DEMO_TREE: NonNullable<StartSample['tree']> = { guessCount: 7, top: { name: 'Jasur', score: 8 }, next: { level: 'gold', left: 3 } };

/** Every section and its states for one person (`ctx`) in language `l`. The builders run only when the section is pressed. */
export function demoCatalog(d: DemoDeps, ctx: Context, l: Lang): Catalog {
  const open = d.openIn(true);
  const openGroup = d.openIn(false);
  const T = (k: Key) => t(l, k);
  const footer = open(T('btnOpen'));
  const start = (id: string, s: Partial<StartSample>): DemoState => ({ id, build: async () => d.startView(ctx, l, { tree: null, exists: false, players: null, days: null, ...s }) });
  const howOf = (id: string, s: Partial<StartSample>, back: 'how:back' | 'how:helpback' = 'how:back'): DemoState => ({ id, build: async () => views.how(l, (await d.startView(ctx, l, { tree: null, exists: false, players: null, days: null, ...s })).howMain, back) });
  const pts = pointsScreens({ points: demoPoints(120, d.botLink), app: d.app, botLink: d.botLink });
  const poor = pointsScreens({ points: demoPoints(10, d.botLink), app: d.app, botLink: d.botLink });
  const cardKb = cardKeyboards(d.aiWish);
  const c = ct(l);
  const premium = CARD_DESIGNS.find((x) => x.premium)?.id ?? 'gold';
  const gate = (g: { consented: boolean; band: string | null; ageOk: boolean }) => gateViewOf(l, g, 'n', d.baseUrl) ?? { text: '', buttons: [] };
  const note = (id: string, kind: string, payload: Record<string, unknown> = {}): DemoState => ({
    id, build: () => { const n: QueuedNotification = { id: 0, userId: 0, kind, payload: { lang: l, ...payload } }; const r = render(n, d.baseUrl, l); return { text: r?.text ?? kind, buttons: r?.buttons ?? [] }; },
  });

  return {
    start: [
      start('new-person', {}),
      start('has-account-no-tree', { exists: true }),
      start('has-account-draft', { exists: true, draftAnswered: 6 }),
      start('tree-no-answers', { tree: { guessCount: 0 } }),
      start('tree-with-answers', { tree: DEMO_TREE }),
      start('tree-top-level-anonymous', { tree: { guessCount: 30, top: { name: null, score: 9 }, next: null } }),
      start('players-and-countdown', { players: 12_480, days: 12 }),
      { id: 'friend-tree-link', build: () => views.treeLink(l, open, 'Ali', TREE_ID) },
      { id: 'friend-tree-link-no-name', build: () => views.treeLink(l, open, null, TREE_ID) },
      { id: 'friend-tree-missing', build: () => views.treeMissing(l, open) },
      { id: 'group-secrets-link', build: () => views.sirOpen(l, open, -1001234567890) },
      { id: 'archa-command-has-tree', build: () => views.archa(l, open, true) },
      { id: 'archa-command-no-tree', build: () => views.archa(l, open, false) },
    ],
    how: [
      howOf('new-person', {}), howOf('has-account-no-tree', { exists: true }), howOf('tree-no-answers', { tree: { guessCount: 0 } }), howOf('tree-with-answers', { tree: DEMO_TREE }),
      { id: 'help-private', build: () => views.help(l, open, true) },
      howOf('opened-from-help', {}, 'how:helpback'),
      { id: 'privacy-private', build: () => views.privacy(l, d.baseUrl, d.app, true) },
    ],
    lang: [
      { id: 'lang-command', build: () => ({ text: T('lang'), buttons: d.langList(l, false) }) },
      { id: 'lang-on-first-message', build: () => ({ text: T('lang'), buttons: d.langList(l, true) }) },
      { id: 'lang-chosen', build: () => views.info(l, open, 'langSet') },
    ],
    letters: [
      { id: 'home-none', build: () => homeView(l, lettersStatus('none', 0, 0), d.now(), ZONE) },
      { id: 'home-waiting', build: () => homeView(l, lettersStatus('waiting', 3, 0), d.now(), ZONE) },
      { id: 'home-opening-day', build: () => homeView(l, lettersStatus('openingDay', 3, 0), d.now(), ZONE) },
      { id: 'home-opened', build: () => homeView(l, lettersStatus('opened', 3, 2), d.now(), ZONE) },
      { id: 'home-no-tree', build: () => noTreeView(l, open(T('btnCreate'))) },
      { id: 'home-link-only', build: () => linkHomeView(l, 20, open(T('btnMakeTree'))) },
      { id: 'inbox', build: () => inboxView(l, INBOX, ZONE, 0) },
      { id: 'inbox-empty', build: () => inboxView(l, [], ZONE, 0) },
      { id: 'sent', build: () => sentView(l, SENT, ZONE, 0) },
      { id: 'sent-empty', build: () => sentView(l, [], ZONE, 0) },
      { id: 'link-list', build: () => linkListView(l, { received: LINK_RECEIVED, sent: LINK_SENT }, ZONE, 0, d.botLink) },
      { id: 'link-list-empty', build: () => linkListView(l, { received: [], sent: [] }, ZONE, 0, d.botLink) },
      { id: 'write-to-friend', build: () => askView(l, { self: false, name: 'Ali', left: 17, selfOpens: '2028-01-01T00:00:00+05:00', zone: ZONE }) },
      { id: 'write-to-myself', build: () => askView(l, { self: true, name: '', left: 17, selfOpens: '2028-01-01T00:00:00+05:00', zone: ZONE }) },
      { id: 'letter-preview', build: () => previewView(l, 'Yangi yil muborak!', 'Ali') },
      { id: 'letter-sealed', build: () => sealedView(l, '2027-01-01T00:00:00+05:00', ZONE, 16) },
      { id: 'inbox-page-2-of-3', build: () => inboxView(l, MANY_INBOX, ZONE, 1) },   // decision 55c: "◀ Oldingi · 2/3 · Keyingi ▶"
      { id: 'sent-page-2-of-3', build: () => sentView(l, MANY_SENT, ZONE, 1) },
      { id: 'who-to-write-to-page-1-of-3', build: () => targetsView(l, MANY_TARGETS, 0) },
      { id: 'who-to-write-to-empty', build: () => targetsView(l, [], 0) },
      { id: 'draft-expired', build: () => views.stale(l, open) },
      { id: 'gate-terms', build: () => gate({ consented: false, band: null, ageOk: false }) },
      { id: 'gate-age', build: () => gate({ consented: true, band: null, ageOk: false }) },
      { id: 'gate-under-13', build: () => gate({ consented: true, band: 'under13', ageOk: false }) },
    ],
    points: [
      { id: 'home', build: () => pts.home(l, 1) },
      { id: 'spend-list', build: () => pts.spendList(l, 1) },
      { id: 'confirm-purchase', build: () => pts.ask(l, 1, 'pro') },
      { id: 'not-enough-points', build: () => poor.ask(l, 1, 'pro') },
      { id: 'bought-pro', build: () => pts.buy(l, 1, 'pro', '0123456789ab') },
      { id: 'bought-designs', build: () => pts.buy(l, 1, 'tree', '0123456789ab') },
      { id: 'packs', build: () => pts.packs(l) },
      { id: 'pay-pack', build: () => pts.pack(l, 1, POINT_PACKS[0]!.id) },
      { id: 'send-menu', build: () => pts.sendMenu(l, 1) },
      { id: 'marathon', build: () => pts.marathon(l, 1) },
      { id: 'rating-guesses', build: () => pts.rating(l, 1, 'guesses', 1) },
      { id: 'rating-guesses-page-2', build: () => pts.rating(l, 1, 'guesses', 2) },
      { id: 'rating-invites-empty', build: () => pts.rating(l, 1, 'invites', 1) },
      { id: 'rules', build: () => pts.rules(l) },
      { id: 'api-down-retry', build: () => ({ text: T('ptsError'), buttons: pts.retry(l, 'pts:home', 'pts:home') }) },
    ],
    group: [
      { id: 'pitch-in-group', build: () => views.groupPitch(l, openGroup) },
      { id: 'game-in-private-chat', build: () => views.qorbobo(l, d.botLink, true) },
      { id: 'game-in-group', build: () => views.qorbobo(l, d.botLink, false) },
      { id: 'member-confirmed', build: () => views.sirGroup(l, d.botLink, -1001234567890) },
      { id: 'member-command-in-private', build: () => views.sirPrivate(l, open) },
      { id: 'help-in-group', build: () => views.help(l, openGroup, false) },
      { id: 'top-in-group', build: () => views.simple(l, openGroup, 'top') },
      { id: 'card-in-group', build: () => views.simple(l, openGroup, 'karta') },
      { id: 'video-in-group', build: () => views.simple(l, openGroup, 'video') },
      { id: 'letters-in-group', build: () => views.simple(l, openGroup, 'maktub') },
      { id: 'card-needs-private-chat', build: () => ({ text: c.privateOnly, buttons: [[{ text: c.menuCard, url: `${d.botLink}?start=card` }]] }) },
    ],
    card: [
      { id: 'ask-name', build: () => ({ text: c.askName, buttons: cardKb.nameKb(l, d.portrait) }) },
      { id: 'ask-kind', build: () => ({ text: c.askKind.replace('{name}', 'Ali'), buttons: cardKb.kindsKb(l) }) },
      { id: 'ask-design', build: () => ({ text: c.askDesign, buttons: cardKb.designsKb(l, [premium], 'c:x') }) },
      { id: 'ask-style', build: () => ({ text: c.askStyle, buttons: cardKb.stylesKb(l) }) },
      { id: 'result', build: () => ({ text: c.caption, buttons: cardKb.resultKb(l, false) }) },
      { id: 'result-pro', build: () => ({ text: c.caption, buttons: cardKb.resultKb(l, false) }) },
      { id: 'design-paid', build: () => cardPaidNotice(l, premium) ?? { text: '', buttons: [] } },
      { id: 'all-designs-paid', build: () => cardPaidNotice(l, 'all') ?? { text: '', buttons: [] } },
      { id: 'edit-ask', build: () => ({ text: ct64(l).editAsk, buttons: [[{ text: ct64(l).btnEditName, callbackData: 'c:rename' }, { text: ct64(l).btnEditSign, callbackData: 'c:sign' }], cardKb.cancelBtn(l, 'c:xp')] }) },
    ],
    notify: [
      ...DEMO_NOTES.map((n) => note(n.id, n.kind, n.payload)),
      { id: 'stop-notifications', build: () => views.stop(l) },
    ],
    admin: [
      { id: 'menu', build: () => adminSay(footer, T('adminMenu')) },
      { id: 'confirm', build: () => adminSay(footer, fill(T('adminConfirm'), { risk: 'medium', action: 'users.ban', preview: kv({ userId: 5551000, hours: 24 }) }), adminButtons.confirm(l, TOKEN)) },
      { id: 'push-refund', build: () => adminSay(footer, fill(T('adminPushRefund'), { id: SAMPLE_ID, user: SAMPLE_ID, charge: '…0123', reason: '' }), adminButtons.refund(l, SAMPLE_ID)) },
      { id: 'push-fraud-flag', build: () => adminSay(footer, fill(T('adminPushFlag'), { id: SAMPLE_ID, kind: 'burst', score: 80, user: SAMPLE_ID }), adminButtons.flag(l, SAMPLE_ID)) },
      { id: 'push-content-report', build: () => adminSay(footer, fill(T('adminPushReport'), { id: SAMPLE_ID, kind: 'question', target: 'q_12', reason: 'typo' }), adminButtons.report(l, SAMPLE_ID)) },
      { id: 'appeal', build: () => adminSay(footer, `#${SAMPLE_ID} ban: spam\n…`, adminButtons.appeal(l, SAMPLE_ID)) },
      { id: 'user-card', build: () => adminSay(footer, kv({ id: SAMPLE_ID, firstName: 'Ali' }), adminButtons.show(l, SAMPLE_ID)) },
      { id: 'summary', build: () => adminSay(footer, fill(T('adminSummary'), { users: 14, refunds: 2, flags: 1, reports: 3, appeals: 0, tickets: 1, failed: 0 })) },
      { id: 'daily-report', build: () => adminSay(footer, formatDailyReport(l, '2026-12-20', REPORT, { pending: 0, failed: 0, oldestPendingSeconds: null })) },
      { id: 'nothing-pending', build: () => adminSay(footer, T('adminNone')) },
      { id: 'done', build: () => adminSay(footer, fill(T('adminDone'), { action: 'users.ban' })) },
      { id: 'cancelled', build: () => adminSay(footer, T('adminCancelled')) },
      { id: 'failed', build: () => adminSay(footer, fill(T('adminFailed'), { code: 'UNAVAILABLE' })) },
      { id: 'usage', build: () => adminSay(footer, fill(T('adminUsage'), { usage: '/ban <id|@username> <hours|perm> <reason>' })) },
    ],
    errors: [
      { id: 'banned', build: () => views.banned(l, open) },
      { id: 'unknown-command', build: () => views.info(l, open, 'unknown') },
      { id: 'temporary-error', build: () => views.info(l, open, 'tempError') },
      { id: 'maintenance', build: () => views.info(l, open, 'errMaintenance') },
      { id: 'feature-off', build: () => views.info(l, open, 'errFeatureOff') },
      { id: 'payment-support-ask', build: () => views.intake(l, 'supportAsk') },
      { id: 'payment-support-info', build: () => views.info(l, open, 'paysupport') },
      { id: 'feedback-ask', build: () => views.intake(l, 'feedbackAsk') },
      { id: 'feedback-off', build: () => views.info(l, open, 'feedbackOff') },
      { id: 'support-saved', build: () => views.info(l, open, 'supportSaved') },
      { id: 'support-limit', build: () => views.info(l, open, 'supportLimit') },
      { id: 'support-cancelled', build: () => views.info(l, open, 'supportCancelled') },
      { id: 'payment-thanks', build: () => views.paid(l, open, 'paidThanks') },
      { id: 'payment-delayed', build: () => views.paid(l, open, 'payDelayed') },
      { id: 'draft-cancelled', build: () => views.info(l, open, 'ltCancelled') },
      { id: 'stale-button', build: () => views.stale(l, open) },   // decision 55b
      { id: 'gift-reply-gone', build: () => views.info(l, open, 'giftReplyGone') },
    ],
  };
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function registerDemo(bot: Bot, d: DemoDeps): void {
  const isOwner = (ctx: Context) => ctx.chat?.type === 'private' && ctx.from?.id === d.ownerId;
  const menuView = (l: Lang): View => ({
    text: t(l, 'demoMenu'),
    buttons: [...Array.from({ length: Math.ceil(DEMO_SECTIONS.length / 2) }, (_v, i) => DEMO_SECTIONS.slice(i * 2, i * 2 + 2).map((id): Button => ({ text: t(l, TITLE[id]), callbackData: `demo:${id}` })))],
  });
  const header = (l: Lang, id: DemoSectionId, state: string): View => ({ text: `▫️ ${t(l, TITLE[id])} · ${state}`, buttons: [[{ text: t(l, 'demoBack'), callbackData: 'demo:menu' }]] });

  // anybody else: the ordinary "unknown command" answer, the tool does not announce itself (same rule as the owner's other commands)
  bot.command('demo', async (ctx, next) => {
    if (!isOwner(ctx)) return next();
    const v = menuView(d.langOf(ctx));
    await d.send(ctx.chat.id, v.text, v.buttons);
  });

  bot.callbackQuery(/^demo:/, async (ctx) => {
    const data = ctx.callbackQuery.data;
    try {
      if (!isOwner(ctx)) return;   // a forwarded or stale button in any other chat does nothing (the finally answers it)
      const l = d.langOf(ctx);
      const chatId = ctx.chat!.id;
      const id = data.slice(5);
      if (id === 'menu') { const v = menuView(l); await d.send(chatId, v.text, v.buttons); return; }
      if (!(DEMO_SECTIONS as readonly string[]).includes(id)) return;
      const section = id as DemoSectionId;
      const states = demoCatalog(d, ctx, l)[section];
      const pause = d.pauseMs ?? 150;
      for (const [i, s] of states.entries()) {
        if (i > 0 && pause > 0) await sleep(pause);
        const h = header(l, section, s.id);
        await d.send(chatId, h.text, h.buttons);
        // a state that cannot be built says so instead of stopping the whole section
        const v = await Promise.resolve(s.build()).catch((): View => ({ text: t(l, 'tempError'), buttons: [[d.openIn(true)(t(l, 'btnOpen'))]] }));
        await d.send(chatId, v.text, v.buttons);
      }
    } finally {
      await d.answer(ctx.callbackQuery.id);
    }
  });
}
