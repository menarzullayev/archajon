import { z } from 'zod';
import { ADMIN_ROLES } from './admin/types.ts';
import { AdminActionBody, InternalAdminBody } from './routes/admin.ts';
import { SocialProofBody } from './routes/social-proof.ts';
import { AuthBody, MeBody, OidcBody } from './app.ts';
import { FunnelBody, LanguageBody, Member, NotificationsBody, FriendModeBody, SourceBody } from './routes/internal.ts';
import { CardJobBody, PackInvoiceBody, PortraitBody, SelfieBody, StatusQuery, UnlockBody, UnlockPointsBody } from './routes/card-internal.ts';
import { GiftBody, MarathonQuery, PointsInvoiceBody, PointsSpendBody, PointsTransferBody } from './routes/points-internal.ts';
import { GroupGameQuestionsBody, GroupGameRewardBody } from './routes/group-game-internal.ts';
import { InvoiceBody } from './routes/invoices.ts';
import { GiftReplyBody, GiftReplyInternalBody } from './routes/gifts.ts';
import { SantaCreateBody, SantaExclusionsBody, SantaGroupBody, SantaJoinBody, SantaWishBody } from './santa.ts';
import { LookBody, LookItemBody } from './routes/looks.ts';
import { BoardQuery, OrnamentsQuery } from './routes/leaderboard.ts';
import { PlaceBody } from './routes/ornaments.ts';
import { LetterBody } from './routes/letters.ts';
import { LettersOp } from './routes/internal.ts';
import { Action, Appeal, Decision, ListQuery } from './routes/moderation.ts';
import { ReportBody } from './routes/content.ts';
import { AgeBody, ConsentBody } from './routes/consent.ts';
import { ContentReportBody } from './routes/content-reports.ts';
import { SOCIAL_OPS } from './routes/social.ts';
import { JobBody, JobsQuery } from './routes/jobs.ts';
import { NotificationPrefs } from './routes/inbox.ts';
import { PromoBody, RefundBody, TransferBody } from './routes/billing.ts';
import { SecretBody } from './routes/secrets.ts';
import { TaskClaimBody } from './routes/daily.ts';
import { CreateTree, CurrentTree, DraftProgressBody, EditTree, GuessBody, QuestionsQuery, VisibilityBody } from './routes/trees.ts';
import { VISIBILITIES } from './domain.ts';
import { DAILY_TASK_CODES, EntriesQuery, REGIONS } from '@archajon/shared';

/**
 * The single list of HTTP operations. docs/api/openapi.json is generated from it (`pnpm --filter @archajon/api openapi`), the request
 * schemas are the SAME zod objects the handlers parse with, and test/openapi.test.ts fails when
 *   - the committed file differs from what this module generates,
 *   - a route exists in the Hono app but not here (or the other way round),
 *   - a real answer does not match its response schema (test/contract.test.ts).
 */
export type Auth = 'none' | 'session' | 'staff' | 'hmac';
export interface Op {
  method: 'get' | 'post' | 'put' | 'patch' | 'delete';
  path: string;                       // Hono style, `:id` (converted to `{id}`)
  tag: string;
  summary: string;
  auth: Auth;
  body?: z.ZodType;
  query?: z.ZodType;
  status: number;                      // success status
  response?: z.ZodType;                // JSON answer; absent = not JSON (file download)
  /** extra failures: status -> error codes the client may see */
  errors?: Record<number, string[]>;
  /** names of path parameters with their type */
  params?: Record<string, 'uuid' | 'integer' | 'string'>;
}

const date = z.string();
const ok = z.object({ ok: z.literal(true) });
const treeId = z.string().uuid();
const tree = z.object({
  id: treeId, title: z.string(), topic: z.string(), level: z.enum(['plain', 'silver', 'gold', 'diamond']), ownerName: z.string(), isOwner: z.boolean(),
  visibility: z.enum(VISIBILITIES).nullable(), acceptsGuesses: z.boolean(), findNumber: z.string().nullable(),
  guessCount: z.number().int(), ornaments: z.array(z.object({ id: z.number().int().optional().describe('Guess id, only for the tree owner'), displayName: z.string(), hidden: z.boolean(), score: z.number().int(), slot: z.number().int(), photo: z.string().nullable().describe('Avatar path of a visible guesser, null when the name is hidden'), placement: z.object({ slot: z.number().int(), branch: z.number().int(), color: z.string() }).optional().describe('The ornament the guesser hung on the tree; absent when not placed') })),
});
const deleted = z.object({ deleted: z.boolean() });
const restored = z.object({ restored: z.boolean() });
const money = z.object({ balance: z.number().int(), duplicate: z.boolean() });
const letter = z.union([
  z.object({ id: z.number().int(), treeId, treeTitle: z.string(), opened: z.literal(true), body: z.string(), authorName: z.string().nullable(), hintLetter: z.string().nullable(), createdAt: date, self: z.boolean(), blocked: z.boolean() }),
  z.object({ id: z.number().int(), treeId, treeTitle: z.string(), opened: z.literal(false), hintLetter: z.string().nullable(), hintWords: z.array(z.string()), createdAt: date, opensAt: date, self: z.boolean(), blocked: z.boolean() }),
]);
const limits = z.object({ dailyLimit: z.number().int(), usedToday: z.number().int(), remaining: z.number().int(), perTree: z.number().int(), resetsAt: date, pro: z.boolean() });
const invoiceLink = z.object({ invoiceId: z.string(), link: z.string(), stars: z.number().int(), expiresAt: z.string() });
const look = z.object({ theme: z.string(), sky: z.string(), star: z.string(), icons: z.string() });
const adminAction = z.object({ id: z.number().int() });
const decision = z.object({ version: z.string(), granted: z.boolean(), at: date }).nullable();

export const Responses = {
  health: z.object({ ok: z.boolean(), db: z.enum(['up', 'down']) }),
  auth: z.object({
    token: z.string(), expiresIn: z.number().int(),
    user: z.object({ id: z.number().int(), firstName: z.string(), languageCode: z.string(), languageChosen: z.boolean().describe('false = still the default: the Mini App may use the Telegram language'), region: z.string().nullable(), timezone: z.string().optional(), isNew: z.boolean() }),
    /** true for a blocked person: the token works only for the decision, the appeal and the data rights (403 BANNED elsewhere) */
    restricted: z.boolean(),
  }),
  stats: z.object({ players: z.number().int().nullable().describe('People with a personal tree, only above 1 000, else null'), days: z.number().int().nullable().describe('Days to 1 January (Tashkent), only from 45 days out up to 30 December, else null') }),
  me: z.object({ id: z.number().int(), createdAt: z.number().describe('Decision 101: when the account was created, ms since the epoch; a topic marked new shows its badge only to people who joined before it was added'), firstName: z.string(), username: z.string().nullable(), region: z.string().nullable(), languageCode: z.string(), timezone: z.string(), hasTree: z.boolean(), draftAnswered: z.number().int().nullable().describe('Decision 83: questions answered of the unfinished tree (0..10) while fresh (30 days), null without a draft; the same number the bot\'s /start uses'), invitedBy: z.object({ name: z.string().nullable(), treeId: treeId.nullable() }).nullable().describe('Who invited the caller through a tree link; name only when that person is public by name; treeId of the inviter\'s personal tree, or null') , hidePhoto: z.boolean().describe('true = the caller\'s Telegram photo is not shown in their ball on any tree (owner decision 54)'), look }),
  mePut: z.object({ region: z.string().nullable(), languageCode: z.string(), timezone: z.string() }),
  looks: z.object({
    items: z.array(z.object({ category: z.enum(['theme', 'sky', 'star', 'icons']), id: z.string(), itemId: z.string(), tier: z.enum(['free', 'regular', 'rare', 'friends']), stars: z.number().int(), points: z.number().int(), owned: z.boolean(),
      friends: z.number().int().nullable().describe('Idea 50: tier friends only, the friends (distinct guessers of the caller\'s tree) that open it; null otherwise') })),
    look, pro: z.boolean(), friends: z.number().int().describe('Idea 50: the caller\'s friends, as the tree level counts them (the most guessed personal tree)'),
  }),
  lookSaved: z.object({ look }),
  lookSpend: z.object({ charged: z.number().int(), balance: z.number().int(), duplicate: z.boolean() }),
  questions: z.object({ questions: z.array(z.object({ id: z.number().int(), body: z.string(), options: z.array(z.string()), emojis: z.array(z.string()).nullable().describe('One emoji per option (playful questions), else null') })) }),
  treeCreated: z.object({ id: treeId }),
  linkLetterCreated: z.object({ id: z.number().int(), code: z.string(), expiresAt: z.string(), remaining: z.number().int().nullable(), duplicate: z.boolean() }),
  linkLetters: z.object({ received: z.array(z.record(z.string(), z.unknown())), sent: z.array(z.record(z.string(), z.unknown())) }),
  compatCreated: z.object({ id: z.string().uuid(), expiresAt: z.string() }),
  compatList: z.object({ tests: z.array(z.record(z.string(), z.unknown())) }),
  compatDetail: z.record(z.string(), z.unknown()),
  compatJoined: z.object({ state: z.string() }),
  compatAnswered: z.object({ finished: z.boolean() }),
  exportSent: z.object({ sent: z.literal(true) }),
  tree,
  myTrees: z.object({ trees: z.array(z.object({ id: treeId, title: z.string(), topic: z.string(), level: z.string(), visibility: z.enum(VISIBILITIES), guessCount: z.number().int(), createdAt: date, current: z.boolean() })) }),
  currentTree: z.object({ id: treeId }),
  treeEdited: z.object({ id: treeId, title: z.string() }),
  treeVisibility: z.object({ id: treeId, visibility: z.enum(VISIBILITIES) }),
  quiz: z.object({ treeId, title: z.string(), alreadyGuessed: z.boolean(), retry: z.object({ used: z.boolean(), invites: z.number().int(), need: z.number().int(), available: z.boolean() }).optional(), questions: z.array(z.object({ position: z.number().int(), id: z.number().int(), body: z.string(), options: z.array(z.string()), emojis: z.array(z.string()).nullable() })) }),
  guess: z.object({ score: z.number().int(), correctAnswers: z.array(z.number().int()), level: z.string(), guessCount: z.number().int() }),
  ornaments: z.object({ ornaments: z.array(z.object({ id: z.number().int().optional().describe('Guess id, only for the tree owner'), displayName: z.string(), hidden: z.boolean(), score: z.number().int(), slot: z.number().int(), createdAt: date })), nextCursor: z.string().nullable() }),
  places: z.object({ places: z.array(z.object({ region: z.enum(REGIONS), trees: z.number().int(), score: z.number().int() })), me: z.object({ region: z.enum(REGIONS).nullable() }) }),
  leaderboard: z.object({
    scope:z.enum(['day', 'region', 'friends']).optional(), category: z.enum(['friends', 'gifts', 'points', 'region']).optional(), period: z.enum(['today', 'week', 'all']).optional(), computedAt: date.nullable(),
    me: z.object({ rank: z.number().int().nullable(), score: z.number().int(), treeId: treeId.nullable(), title: z.string().nullable(), listed: z.boolean() }).optional(),
    entries: z.array(z.object({ rank: z.number().int(), treeId, title: z.string(), level: z.string(), ownerName: z.string(), guessCount: z.number().int(), isMe: z.boolean(), answered: z.boolean().optional().describe('scope=friends only: the caller already answered this tree') })),
  }),
  letterSent: z.object({ id: z.number().int(), createdAt: date, opensAt: date, self: z.boolean(), remaining: z.number().int(), treeRemaining: z.number().int() }),
  lettersSent: z.object({ letters: z.array(z.object({ id: z.number().int(), treeId, recipientName: z.string().nullable(), self: z.boolean(), body: z.string(), createdAt: date, opensAt: date, status: z.enum(['sealed', 'opened']), openedByOwner: z.boolean(), canDelete: z.boolean() })) }),
  lettersStatus: z.object({ hasTree: z.boolean(), state: z.enum(['none', 'waiting', 'openingDay', 'opened']), total: z.number().int(), opened: z.number().int(), closed: z.number().int(), treeId: treeId.nullable(), opensAt: date.nullable(), selfOpensAt: date.nullable(), latestHint: z.object({ letter: z.string().nullable(), words: z.array(z.string()) }).nullable(), limits }),
  lettersTargets: z.object({ targets: z.array(z.object({ treeId, name: z.string().nullable() })), ownTreeId: treeId.nullable() }),
  lettersBlocked: z.object({ blocked: z.boolean() }),
  unlockAll: z.object({ opened: z.number().int(), charged: z.number().int(), balance: z.number().int().optional() }),
  invoiceLink,
  lettersOp: z.record(z.string(), z.unknown()),
  letters: z.object({ letters: z.array(letter) }),
  unlock: z.object({ opened: z.literal(true), charged: z.number().int(), balance: z.number().int().optional() }),
  deleted, restored,
  reportCreated: adminAction,
  contentReportCreated: z.object({ id: z.number().int(), created: z.boolean() }),
  moderationDone: adminAction,
  reports: z.object({ reports: z.array(z.object({ id: z.number().int(), reporterId: z.number().int(), targetKind: z.string(), targetId: z.string(), reason: z.string(), details: z.string().nullable(), status: z.string(), createdAt: date })) }),
  appeals: z.object({ appeals: z.array(z.object({ id: z.number().int(), actionId: z.number().int(), userId: z.number().int(), body: z.string(), status: z.string(), createdAt: date, actionKind: z.string(), actionReason: z.string() })) }),
  decision: z.object({ id: z.number().int(), status: z.enum(['accepted', 'rejected']) }),
  myModeration: z.object({ actions: z.array(z.object({ id: z.number().int(), kind: z.string(), targetKind: z.string(), reason: z.string(), expiresAt: date.nullable(), createdAt: date, appealStatus: z.string().nullable() })) }),
  appealFiled: z.object({ id: z.number().int(), status: z.literal('open') }),
  deletionRequested: z.object({ id: z.number().int(), status: z.literal('grace'), graceUntil: date }),
  deletionStatus: z.union([z.object({ status: z.literal('none') }), z.object({ id: z.number().int(), status: z.string(), requestedAt: date, graceUntil: date })]),
  deletionCancelled: z.object({ cancelled: z.literal(true) }),
  exportRequested: z.object({ id: z.string().uuid(), status: z.literal('requested') }),
  exports: z.object({ exports: z.array(z.object({ id: z.string().uuid(), status: z.string(), requestedAt: date, readyAt: date.nullable(), expiresAt: date.nullable() })) }),
  secretCreated: z.object({ id: z.string().uuid() }),
  secrets: z.object({ secrets: z.array(z.object({
    id: z.string().uuid(), body: z.string(), createdAt: date,
    closed: z.boolean(), guessCount: z.number().int(), isMine: z.boolean(),
    mine: z.object({ guessedUserId: z.number().int(), correct: z.boolean() }).nullable(),
    revealed: z.object({ id: z.number().int(), name: z.string() }).nullable(),
  })) }),
  groupMembers: z.object({ members: z.array(z.object({ id: z.number().int(), name: z.string() })) }),
  secretGuess: z.object({ correct: z.boolean() }),
  invoice: z.object({ invoiceId: z.string(), link: z.string(), stars: z.number().int(), expiresAt: date }),
  balance: z.object({ balance: z.number().int() }),
  entitlements: z.object({ pro: z.object({ active: z.boolean() }).passthrough(), items: z.array(z.unknown()) }),
  promo: money, transfer: money,
  refundRequest: z.object({ id: z.number().int(), status: z.literal('requested') }),
  subscription: z.object({ cancelled: z.literal(true), validUntil: date }),
  treeSummary: z.object({ treeId, title: z.string(), guessCount: z.number().int(), ownerId: z.number().int(), ownerName: z.string().nullable() }),
  treeSummaryOwn: z.object({
    treeId, title: z.string(), guessCount: z.number().int(), ownerId: z.number().int(), ownerName: z.string().nullable(),
    top: z.object({ name: z.string().nullable().describe('The display name already shown on the tree; null when the guesser hid it'), score: z.number().int(), total: z.number().int().describe('Idea 1: the questions the score is out of (10, or 8 on a quick tree)') }).nullable().describe('Decision 58: the best guesser (best score, then the earliest); null without guesses'),
    next: z.object({ level: z.enum(['silver', 'gold', 'diamond']), left: z.number().int() }).nullable().describe('Decision 58: the next level and how many more friends it needs; null at the top level'),
    trees: z.number().int().describe('Idea 43: how many own trees the person has'),
    friends: z.number().int().describe('Idea 43: distinct friends who guessed any of the own trees'),
  }),
  userStatus: z.object({ exists: z.boolean(), banned: z.boolean(), language: z.string().nullable(), notificationsOn: z.boolean(), timezone: z.string().nullable(), draftAnswered: z.number().int().nullable().describe('Decision 56: questions answered of the unfinished tree (0..10), null when unknown or older than 30 days') }),
  updated: z.object({ updated: z.boolean() }),
  tracked: z.object({ tracked: z.boolean() }),
  sourceRecorded: z.object({ recorded: z.boolean() }),
  adminActions: z.object({ role: z.enum(ADMIN_ROLES), actions: z.array(z.object({ name: z.string(), risk: z.enum(['low', 'medium', 'high']), reveals: z.string().nullable() })) }),
  adminResult: z.discriminatedUnion('status', [
    z.object({ status: z.literal('done'), action: z.string(), result: z.unknown() }),
    z.object({ status: z.literal('pending'), token: z.string().uuid(), expiresAt: date, action: z.string(), risk: z.enum(['low', 'medium', 'high']), preview: z.unknown() }),
    z.object({ status: z.literal('cancelled') }),
  ]),
  consents: z.object({
    required: z.object({ terms: z.string(), privacy: z.string(), marketing: z.string() }),
    consents: z.object({ terms: decision, privacy: decision, marketing: decision }),
    accepted: z.boolean(),
    age: z.object({ band: z.enum(['under13', '13_15', '16_17', '18plus']).nullable(), allowed: z.boolean() }),
  }),
  consentRecorded: z.object({ id: z.number().int(), created: z.boolean() }),
  age: z.object({ band: z.enum(['under13', '13_15', '16_17', '18plus']), allowed: z.boolean(), blocked: z.boolean() }),
  cardState: z.object({ pro: z.boolean(), designs: z.array(z.string()), videoFree: z.boolean() }),
  cardUnlock: z.object({ link: z.string().url(), stars: z.number().int().positive() }),
  cardJob: z.object({ state: z.enum(['queued', 'running', 'done', 'failed', 'rejected']), text: z.string().nullable(), hasFile: z.boolean(), refunded: z.boolean() }),
  notificationPrefs: z.object({ friendAnswers: z.boolean(), friendMode: z.enum(['each', 'digest', 'off']).describe('Idea 47: each friend answer as its own push (default), one digest at most every 3 hours, or none; friendAnswers = friendMode is not off'), letters: z.boolean(), reminders: z.boolean() }),
  jobsAvailability: z.object({ kinds: z.object({ poem: z.boolean(), ai_image: z.boolean(), ai_video: z.boolean(), greeting_video: z.boolean() }) }),
  jobAccepted: z.object({ jobId: z.string().uuid(), created: z.boolean(), charged: z.number().int() }),
  job: z.object({
    id: z.string().uuid(), kind: z.enum(['poem', 'ai_image', 'ai_video', 'greeting_video']), state: z.enum(['queued', 'running', 'done', 'failed']),
    createdAt: date, finishedAt: date.nullable(), text: z.string().nullable(), hasFile: z.boolean(), refunded: z.boolean(),
  }),
  transactions: z.object({
    transactions: z.array(z.object({ id: z.number().int(), delta: z.number().int(), balanceAfter: z.number().int(), reason: z.string(), chargeId: z.string().nullable(), createdAt: date })),
    nextCursor: z.number().int().nullable(),
  }),
  payments: z.object({
    payments: z.array(z.object({ id: z.number().int(), stars: z.number().int(), points: z.number().int().nullable(), requested: z.boolean(), createdAt: date })),
    nextCursor: z.number().int().nullable(),
  }),
  jobList: z.object({
    jobs: z.array(z.object({ id: z.string().uuid(), kind: z.enum(['poem', 'ai_image', 'ai_video', 'greeting_video']), state: z.enum(['queued', 'running', 'done', 'failed']), createdAt: date, finishedAt: date.nullable(), hasFile: z.boolean(), refunded: z.boolean() })),
    nextCursor: z.string().uuid().nullable(),
  }),
  daily: z.object({
    enabled: z.boolean(), day: z.string(), timezone: z.string(),
    gift: z.object({
      claimed: z.boolean(), claimable: z.boolean(), needsTree: z.boolean(), streak: z.number().int(), best: z.number().int(),
      /** points the next claim gives (base + the streak milestone bonus) */
      points: z.number().int(), bonus: z.number().int(), milestones: z.array(z.object({ days: z.number().int(), bonus: z.number().int() })),
    }),
    tasks: z.array(z.object({ code: z.enum(DAILY_TASK_CODES), target: z.number().int(), progress: z.number().int(), points: z.number().int(), state: z.enum(['open', 'claimable', 'claimed']) })),
  }),
  /** paid=false: the claim is saved and the ledger booking is retried by the worker (balance is then null) */
  giftClaimed: z.object({ points: z.number().int(), bonus: z.number().int(), streak: z.number().int(), day: z.string(), paid: z.boolean(), balance: z.number().int().nullable() }),
  taskClaimed: z.object({ points: z.number().int(), code: z.enum(DAILY_TASK_CODES), day: z.string(), paid: z.boolean(), balance: z.number().int().nullable() }),
  referrals: z.object({
    opened: z.number().int(), joined: z.number().int(), guessed: z.number().int(),
    treeLevels: z.object({ plain: z.number().int(), silver: z.number().int(), gold: z.number().int(), diamond: z.number().int() }),
    /** from the ledger; null while the ledger cannot be reached */
    rewards: z.object({ credited: z.number().int(), points: z.number().int() }).nullable(),
  }),
  feedRecent: z.object({
    events: z.array(z.object({
      kind: z.enum(['tree_created', 'friends_milestone']), name: z.string().nullable(), region: z.string().nullable(),
      count: z.number().int().optional().describe('friends_milestone: the milestone reached (5, 10, 15, 25, 40)'), at: date,
    })),
  }),
  /** the notifications centre (owner decisions 20, 105): stored events, app news and today's rewards, newest first; `read` is per item; `unread` counts the items not read */
  notifications: z.object({
    items: z.array(z.object({
      id: z.string(), kind: z.enum(['gift_ready', 'task_ready', 'friend_guessed', 'new_letter', 'tier_up', 'rank_up', 'news']), at: date, read: z.boolean(),
      /** rewards: pending (claim in Tasks), completed or expired; everything else none */
      actionStatus: z.enum(['none', 'pending', 'completed', 'expired']),
      /** friend_guessed: the guesser's name (their anonymous label when hidden) and score */
      name: z.string().optional(), score: z.number().int().optional(), total: z.number().int().optional().describe('friend_guessed: the questions the score is out of (10, or 8 on a quick tree)'),
      treeId: z.string().uuid().optional(),
      /** gift_ready: points; task_ready: tasks ready; tier_up: the new number of places; rank_up: the new rank */
      value: z.number().int().optional(),
      /** news: the title in the caller's language and an in-app path */
      title: z.string().optional(), link: z.string().nullable().optional(),
    })),
    unread: z.number().int(),
  }),
  /** decision 53: the gifts on the caller's tree and the caller's reply to each; the sender is never part of it */
  gifts: z.object({ gifts: z.array(z.object({ id: z.string().uuid(), giftId: z.string(), createdAt: date, reply: z.object({ text: z.string(), createdAt: date }).nullable() })) }),
  giftReplied: z.object({ id: z.string().uuid(), text: z.string(), createdAt: date }),
  santaRoom: z.object({
    id: z.string().uuid(), title: z.string(), inviteCode: z.string(), budgetNote: z.string().nullable(), state: z.enum(['open', 'drawn', 'closed']),
    isOrganizer: z.boolean(), revealAt: date, revealed: z.boolean(), rounds: z.number().int(),
    members: z.array(z.object({ userId: z.number().int(), name: z.string(), hasWish: z.boolean() })),
    myWish: z.string().nullable(), myTarget: z.object({ name: z.string(), wish: z.string().nullable() }).nullable(),
    pairs: z.array(z.object({ giver: z.string(), target: z.string(), wish: z.string().nullable() })).nullable(),
    exclusions: z.array(z.tuple([z.number().int(), z.number().int()])).nullable(),
  }),
  devices: z.object({ sessions: z.array(z.object({ id: z.string().uuid(), platform: z.enum(['ios', 'android', 'tdesktop', 'macos', 'web', 'other']).nullable(), issuedAt: date, expiresAt: date, current: z.boolean() })) }),
  sessionsRevoked: z.object({ revoked: z.number().int() }),
  santaRooms: z.object({ rooms: z.array(z.object({ id: z.string().uuid(), title: z.string(), state: z.enum(['open', 'drawn', 'closed']), isOrganizer: z.boolean(), members: z.number().int(), inviteCode: z.string() })) }),
  santaWish: z.object({ wish: z.string() }),
  santaExclusions: z.object({ pairs: z.array(z.tuple([z.number().int(), z.number().int()])) }),
  santaDrawn: z.object({ round: z.number().int(), members: z.number().int() }),
  santaGroup: z.object({ roomId: z.string().uuid(), inviteCode: z.string(), title: z.string(), created: z.boolean() }),
  ok,
};

const LinkLetterBody = z.object({ body: z.string().min(1).max(2000), anonymous: z.boolean(), greeting: z.object({ kind: z.enum(['mother', 'father', 'sweetheart', 'friend', 'teacher', 'other']), name: z.string().min(1).max(24), opensNow: z.boolean() }).optional() });
const CompatAnswerDoc = z.object({ position: z.number().int().min(1).max(10), answer: z.number().int().min(0).max(3) });
const E = (status: number, ...codes: string[]) => ({ [status]: codes });
const idErr = E(400, 'INVALID_ID');

export const OPS: Op[] = [
  { method: 'get', path: '/v1/social-proof', tag: 'trees', summary: 'Idea 6: real people\'s tree choices (topics, designs, looks) and the count of real trees; cached 5 min; no ids, no answers', auth: 'session', status: 200, response: SocialProofBody, errors: {} },
  { method: 'get', path: '/health', tag: 'platform', summary: 'Liveness and database check', auth: 'none', status: 200, response: Responses.health, errors: { 503: ['db down'] } },
  { method: 'post', path: '/v1/auth', tag: 'auth', summary: 'Exchange signed Telegram initData for a session token', auth: 'none', body: AuthBody, status: 200, response: Responses.auth,
    errors: { ...E(400, 'INVALID_JSON', 'INVALID_BODY'), ...E(401, 'INVALID_INIT_DATA', 'INIT_DATA_EXPIRED'), ...E(403, 'AGE_RESTRICTED'), ...E(429, 'RATE_LIMITED') } },
  { method: 'post', path: '/v1/auth/oidc', tag: 'auth', summary: 'Web login for staff: exchange a Log In With Telegram (OIDC, PKCE) authorization code for a session token; 503 until the Client ID/Secret are configured', auth: 'none', body: OidcBody, status: 200, response: Responses.auth,
    errors: { ...E(400, 'INVALID_JSON', 'INVALID_BODY'), ...E(401, 'UNAUTHORIZED'), ...E(403, 'BANNED'), ...E(429, 'RATE_LIMITED'), ...E(502, 'OIDC_UNAVAILABLE'), ...E(503, 'NOT_CONFIGURED') } },
  { method: 'get', path: '/v1/me', tag: 'profile', summary: 'The caller\'s profile', auth: 'session', status: 200, response: Responses.me },
  { method: 'get', path: '/v1/stats', tag: 'profile', summary: 'The numbers of the first screen: players (above 1 000) and days to New Year. Open before the terms are accepted; cached 5 minutes', auth: 'session', status: 200, response: Responses.stats },
  { method: 'get', path: '/v1/feed/recent', tag: 'profile', summary: 'Live feed of the first screen: new trees and friend-count milestones (5, 10, 15, 25, 40) from the last 48 h, newest first, at most 20. The first name only when the person is shown by name publicly, otherwise null; never ids, usernames or tree ids; cached 30 s; open before the terms are accepted', auth: 'session', status: 200, response: Responses.feedRecent },
  { method: 'put', path: '/v1/me', tag: 'profile', summary: 'Set region, language, the device time zone (IANA; moves the still closed wishes once) and/or hidePhoto (the Telegram photo is not shown on other people\'s trees)', auth: 'session', body: MeBody, status: 200, response: Responses.mePut, errors: { ...E(400, 'INVALID_JSON', 'INVALID_BODY', 'BAD_TIMEZONE'), ...E(429, 'TIMEZONE_LIMIT') } },
  { method: 'put', path: '/v1/me/draft-progress', tag: 'profile', summary: 'Decision 56: the Mini App reports how many of the 10 questions of the unfinished tree are answered (0..10), so the bot\'s /start can say how many are left; ignored once the caller has a tree', auth: 'session', body: DraftProgressBody, status: 200, response: Responses.ok, errors: E(400, 'INVALID_JSON', 'INVALID_BODY') },
  { method: 'get', path: '/v1/looks', tag: 'looks', summary: 'Tree workshop catalog: every look with its tier, price in Stars and points, whether the caller owns it (free, bought, look_all or Pro; a friends look once the caller\'s tree has its friends) and the caller\'s current selection', auth: 'session', status: 200, response: Responses.looks, errors: E(502, 'PAYMENT_UNAVAILABLE') },
  { method: 'put', path: '/v1/me/look', tag: 'looks', summary: 'Save the caller\'s look selection (only looks the caller owns; 403 NOT_OWNED otherwise)', auth: 'session', body: LookBody, status: 200, response: Responses.lookSaved,
    errors: { ...E(400, 'INVALID_JSON', 'INVALID_BODY'), ...E(403, 'NOT_OWNED'), ...E(502, 'PAYMENT_UNAVAILABLE') } },
  { method: 'post', path: '/v1/looks/invoice', tag: 'looks', summary: 'A Telegram Stars invoice link for one paid look or the look_all bundle (price from the ledger)', auth: 'session', body: LookItemBody, status: 201, response: Responses.invoice,
    errors: { ...E(400, 'INVALID_JSON', 'INVALID_BODY', 'LOOK_NOT_FOR_SALE'), ...E(404, 'UNKNOWN_ITEM'), ...E(409, 'ALREADY_OWNED'), ...E(429, 'TOO_MANY_OPEN_INVOICES'), ...E(502, 'PAYMENT_UNAVAILABLE') } },
  { method: 'post', path: '/v1/looks/buy-with-points', tag: 'looks', summary: 'Buy one paid look or the look_all bundle for points through the ledger (idempotent; owned for good)', auth: 'session', body: LookItemBody, status: 200, response: Responses.lookSpend,
    errors: { ...E(400, 'INVALID_JSON', 'INVALID_BODY', 'LOOK_NOT_FOR_SALE'), ...E(404, 'UNKNOWN_ITEM'), ...E(409, 'ALREADY_OWNED', 'INSUFFICIENT_POINTS'), ...E(502, 'PAYMENT_UNAVAILABLE') } },
  { method: 'get', path: '/v1/me/consents', tag: 'consent', summary: 'Required legal text versions, the latest decision per kind, whether terms and privacy are accepted at the required version, and the age band', auth: 'session', status: 200, response: Responses.consents },
  { method: 'post', path: '/v1/me/consents', tag: 'consent', summary: 'Record accepting or revoking terms, privacy or marketing at the required version (append-only; created=false when the latest decision is the same)', auth: 'session', body: ConsentBody, status: 201, response: Responses.consentRecorded,
    errors: { ...E(400, 'INVALID_JSON', 'INVALID_BODY'), ...E(409, 'CONSENT_VERSION_STALE') } },
  { method: 'put', path: '/v1/me/age', tag: 'consent', summary: 'Declare the age band once; under13 wipes the account (blocked=true) and the session dies; a different band later is refused', auth: 'session', body: AgeBody, status: 200, response: Responses.age,
    errors: { ...E(400, 'INVALID_JSON', 'INVALID_BODY'), ...E(409, 'AGE_ALREADY_SET') } },
  { method: 'post', path: '/v1/jobs', tag: 'jobs', summary: 'Start an AI or video job: price from the ledger, idempotent on idempotencyKey (a retry returns the same job and never charges twice), 20 per hour', auth: 'session', body: JobBody, status: 202, response: Responses.jobAccepted,
    errors: { ...E(400, 'INVALID_JSON', 'INVALID_BODY', 'BAD_JOB'), ...E(409, 'INSUFFICIENT_POINTS', 'JOB_KEY_REUSED', 'KIND_UNAVAILABLE'), ...E(429, 'RATE_LIMITED'), ...E(502, 'PAYMENT_UNAVAILABLE') } },
  { method: 'get', path: '/v1/jobs/availability', tag: 'jobs', summary: 'Decision 94: which AI kinds the worker can serve now (poem, ai_image, ai_video, greeting_video); false = shown as coming soon and refused by POST /v1/jobs before any charge', auth: 'session', status: 200, response: Responses.jobsAvailability, errors: E(401, 'UNAUTHORIZED') },
  { method: 'get', path: '/v1/jobs', tag: 'jobs', summary: 'The caller\'s own jobs, newest first, keyset pagination (cursor = nextCursor of the previous page)', auth: 'session', query: JobsQuery, status: 200, response: Responses.jobList, errors: E(400, 'INVALID_QUERY') },
  { method: 'get', path: '/v1/jobs/:id/file', tag: 'jobs', summary: 'Download the image or video of one of the caller\'s finished jobs (another person\'s job, a job without a file or a swept file answers 404)', auth: 'session', params: { id: 'uuid' }, status: 200,
    errors: { ...idErr, ...E(404, 'NOT_FOUND'), ...E(503, 'NOT_CONFIGURED') } },
  { method: 'get', path: '/v1/jobs/:id', tag: 'jobs', summary: 'State of one of the caller\'s own jobs (another person\'s job answers 404)', auth: 'session', params: { id: 'uuid' }, status: 200, response: Responses.job, errors: { ...idErr, ...E(404, 'NOT_FOUND') } },
  { method: 'get', path: '/v1/questions', tag: 'trees', summary: 'Random built-in questions (no answers)', auth: 'session', query: QuestionsQuery, status: 200, response: Responses.questions, errors: E(400, 'INVALID_QUERY') },
  { method: 'post', path: '/v1/trees', tag: 'trees', summary: 'Create the caller\'s personal tree', auth: 'session', body: CreateTree, status: 201, response: Responses.treeCreated,
    errors: { ...E(400, 'INVALID_JSON', 'INVALID_BODY', 'UNKNOWN_QUESTION'), ...E(409, 'TREE_EXISTS') } },
  { method: 'get', path: '/v1/me/trees', tag: 'trees', summary: 'The caller\'s personal trees, oldest first ("Archalarim"); empty without one', auth: 'session', status: 200, response: Responses.myTrees },
  { method: 'put', path: '/v1/me/current-tree', tag: 'trees', summary: 'The tree /v1/trees/me shows; 404 for a tree that is not the caller\'s', auth: 'session', status: 200, body: CurrentTree, response: Responses.currentTree, errors: { ...E(400, 'INVALID_JSON', 'INVALID_BODY'), ...E(404, 'NOT_FOUND') } },
  { method: 'get', path: '/v1/trees/me', tag: 'trees', summary: 'The caller\'s own tree', auth: 'session', status: 200, response: Responses.tree, errors: E(404, 'NOT_FOUND') },
  { method: 'get', path: '/v1/trees/:id/portrait', tag: 'trees', summary: 'idea 20: the owner only: the friends\' portrait (nothing under 3 answers; aggregates only)', auth: 'session', params: { id: 'uuid' }, status: 200, errors: { ...idErr, ...E(403, 'NOT_OWNER'), ...E(404, 'NOT_FOUND') } },
  { method: 'get', path: '/v1/trees/:id', tag: 'trees', summary: 'Public tree view', auth: 'session', params: { id: 'uuid' }, status: 200, response: Responses.tree, errors: { ...idErr, ...E(404, 'NOT_FOUND') } },
  { method: 'patch', path: '/v1/trees/:id', tag: 'trees', summary: 'Rename the caller\'s tree', auth: 'session', params: { id: 'uuid' }, body: EditTree, status: 200, response: Responses.treeEdited,
    errors: { ...E(400, 'INVALID_ID', 'INVALID_BODY'), ...E(403, 'NOT_OWNER'), ...E(404, 'NOT_FOUND') } },
  { method: 'get', path: '/v1/trees/:id/share-card/:kind', tag: 'trees', summary: 'SVG share card of a tree: kind story|og|qr, lang uz|ru|en|kk|tg|tr|ar (default uz). Every fetch counts a view; a closed tree is only for its owner', auth: 'session', params: { id: 'uuid', kind: 'string' }, status: 200,
    errors: { ...E(400, 'INVALID_ID', 'INVALID_QUERY'), ...E(403, 'TREE_CLOSED'), ...E(404, 'NOT_FOUND') } },
  { method: 'post', path: '/v1/trees/:id/share-card/:kind/shared', tag: 'trees', summary: 'Tells the tree stats that a share card was shared (counted once per call)', auth: 'session', params: { id: 'uuid', kind: 'string' }, status: 201, response: z.object({ ok: z.boolean(), kind: z.string() }),
    errors: { ...E(400, 'INVALID_ID', 'INVALID_QUERY'), ...E(403, 'TREE_CLOSED'), ...E(404, 'NOT_FOUND') } },
  { method: 'get', path: '/v1/me/experiments', tag: 'account', summary: 'The variant of each active experiment for the caller (sticky, assigned once)', auth: 'session', status: 200, response: z.object({ experiments: z.record(z.string(), z.string().nullable()) }), errors: {} },
  { method: 'put', path: '/v1/trees/:id/ornament', tag: 'guesses', summary: 'Hang your ornament on a free slot of a tree you answered (one per answer; palette colours only)', auth: 'session', params: { id: 'uuid' }, body: PlaceBody, status: 201, response: z.object({ treeId, slot: z.number().int(), branch: z.number().int(), color: z.string() }),
    errors: { ...E(400, 'INVALID_ID', 'INVALID_JSON', 'INVALID_BODY'), ...E(403, 'NOT_GUESSED'), ...E(404, 'NOT_FOUND'), ...E(409, 'ALREADY_PLACED', 'SLOT_TAKEN') } },
  { method: 'delete', path: '/v1/trees/:id/ornament', tag: 'guesses', summary: 'Take your ornament down (your answer stays)', auth: 'session', params: { id: 'uuid' }, status: 200, response: z.object({ removed: z.boolean() }), errors: { ...idErr } },
  { method: 'put', path: '/v1/trees/:id/visibility', tag: 'trees', summary: 'Owner only: link (guessable and ranked), unlisted (guessable by link, never ranked) or closed (no new guesses; the owner can reopen)', auth: 'session', params: { id: 'uuid' }, body: VisibilityBody, status: 200, response: Responses.treeVisibility,
    errors: { ...E(400, 'INVALID_ID', 'INVALID_JSON', 'INVALID_BODY'), ...E(403, 'NOT_OWNER'), ...E(404, 'NOT_FOUND') } },
  { method: 'get', path: '/v1/trees/:id/quiz', tag: 'guesses', summary: 'The quiz of a tree (no correct answers)', auth: 'session', params: { id: 'uuid' }, status: 200, response: Responses.quiz, errors: { ...idErr, ...E(403, 'TREE_CLOSED'), ...E(404, 'NOT_FOUND') } },
  { method: 'post', path: '/v1/trees/:id/guess', tag: 'guesses', summary: 'Submit answers; the server scores them. hideName=true: the name is not stored and readers see a localized "Anonim"', auth: 'session', params: { id: 'uuid' }, body: GuessBody, status: 201, response: Responses.guess,
    errors: { ...E(400, 'INVALID_ID', 'INVALID_BODY'), ...E(403, 'OWN_TREE', 'TREE_CLOSED'), ...E(404, 'NOT_FOUND'), ...E(409, 'ALREADY_GUESSED') } },
  { method: 'get', path: '/v1/guest/trees/:id', tag: 'guesses', summary: 'Browser play (idea 31): the questions of a tree without correct answers; 404 unless GUEST_TOKEN_KEY is set', auth: 'none', params: { id: 'uuid' }, status: 200,
    response: z.object({ treeId: z.string().uuid(), title: z.string(), lang: z.string(), questions: z.array(z.object({ body: z.string(), options: z.array(z.string()), emojis: z.array(z.string()).nullable().describe('One emoji per option (playful and quick questions), else null') })) }),
    errors: { ...idErr, ...E(403, 'TREE_CLOSED'), ...E(429, 'RATE_LIMITED') } },
  { method: 'post', path: '/v1/guest/trees/:id/score', tag: 'guesses', summary: 'Browser play (idea 31): scores one attempt and issues a guest token (24 h, one use). Stores nothing; 3 attempts per client and tree a day', auth: 'none', params: { id: 'uuid' },
    body: z.object({ answers: z.array(z.number().int().min(0).max(3)).min(8).max(10).describe('One per question of the tree: 10, or 8 on a quick tree (options 0..1)') }), status: 200,
    response: z.object({ treeId: z.string().uuid(), score: z.number().int(), token: z.string(), expiresInSeconds: z.number().int() }),
    errors: { ...E(400, 'INVALID_ID', 'INVALID_BODY'), ...E(403, 'TREE_CLOSED'), ...E(429, 'RATE_LIMITED') } },
  { method: 'post', path: '/v1/me/guest-claim', tag: 'guesses', summary: 'Connected person saves a guest token\'s answers on the tree (once per token; same rules as a guess; no referral until connected)', auth: 'session',
    body: z.object({ token: z.string(), displayName: z.string().optional(), hideName: z.boolean().optional() }), status: 201,
    response: z.object({ treeId: z.string().uuid(), score: z.number().int(), total: z.number().int().describe('Idea 1: the questions the score is out of (10, or 8 on a quick tree)'), guessCount: z.number().int() }),
    errors: { ...E(400, 'GUEST_TOKEN_INVALID', 'INVALID_BODY'), ...E(403, 'OWN_TREE', 'TREE_CLOSED'), ...E(404, 'NOT_FOUND'), ...E(409, 'ALREADY_GUESSED', 'GUEST_TOKEN_USED') } },
  { method: 'put', path: '/v1/trees/:id/find-number', tag: 'guesses', summary: 'Idea 13: the owner switches the tree on (a random 6-digit number, kept on repeat) or off (not findable). Off by default', auth: 'session', params: { id: 'uuid' }, body: z.strictObject({ on: z.boolean() }), status: 200,
    response: z.object({ treeId: z.string().uuid(), findNumber: z.string().nullable() }), errors: { ...E(400, 'INVALID_BODY'), ...E(403, 'NOT_OWNER'), ...E(404, 'NOT_FOUND') } },
  { method: 'get', path: '/v1/trees/:id/rounds', tag: 'guesses', summary: 'Idea 49: the owner\'s rounds of a series, newest first, with the answers each has and the current one', auth: 'session', params: { id: 'uuid' }, status: 200,
    response: z.object({ origin: z.string().uuid(), rounds: z.array(z.object({ treeId: z.string().uuid(), round: z.number().int(), guessCount: z.number().int(), current: z.boolean() })) }), errors: { ...idErr, ...E(403, 'NOT_OWNER'), ...E(404, 'NOT_FOUND') } },
  { method: 'put', path: '/v1/trees/:id/round', tag: 'guesses', summary: 'Idea 49: the owner switches the current round of a series (the links answer it)', auth: 'session', params: { id: 'uuid' }, body: z.strictObject({ round: z.number().int().min(1).max(1000) }), status: 200,
    response: z.object({ origin: z.string().uuid(), treeId: z.string().uuid(), round: z.number().int() }), errors: { ...idErr, ...E(400, 'INVALID_BODY'), ...E(403, 'NOT_OWNER'), ...E(404, 'NO_ROUND', 'NOT_FOUND') } },
  { method: 'post', path: '/v1/trees/:id/rounds', tag: 'guesses', summary: 'Idea 49: a second round after 3 friends answered the current one: new questions (built-in ones not used in the series), it becomes current. 409 ROUND_LOCKED before that', auth: 'session', params: { id: 'uuid' }, body: z.strictObject({ questions: z.array(z.any()) }), status: 201,
    response: z.object({ origin: z.string().uuid(), treeId: z.string().uuid(), round: z.number().int() }), errors: { ...idErr, ...E(400, 'INVALID_BODY', 'UNKNOWN_QUESTION'), ...E(403, 'NOT_OWNER'), ...E(404, 'NOT_FOUND'), ...E(409, 'ROUND_LOCKED', 'QUESTIONS_REUSED') } },
  { method: 'get', path: '/v1/spin', tag: 'me', summary: 'Idea 19: the daily spin state: free spin today, bonus spins earned by invited friends who played, the pity progress and the collection', auth: 'session', status: 200,
    response: z.object({ today: z.string(), freeAvailable: z.boolean(), bonusAvailable: z.number().int(), pity: z.object({ since: z.number().int(), guaranteeAt: z.number().int() }), collection: z.array(z.object({ id: z.string(), rarity: z.string(), glyph: z.string(), count: z.number().int() })) }), errors: {} },
  { method: 'post', path: '/v1/spin', tag: 'me', summary: 'Idea 19: one spin (free once a day, or a bonus spin). The same key returns the same spin and never a second one. 409 NO_SPIN when none is left', auth: 'session', body: z.strictObject({ key: z.string().uuid() }), status: 200,
    response: z.object({ kind: z.enum(['free', 'bonus']), replayed: z.boolean(), prize: z.object({ id: z.string(), rarity: z.string(), glyph: z.string() }) }), errors: { ...E(400, 'INVALID_BODY'), ...E(409, 'NO_SPIN') } },
  { method: 'post', path: '/v1/trees/:id/prepared-share', tag: 'guesses', summary: 'Idea 12: the owner gets a message the bot prepared with the tree link (Telegram shareMessage); the link must be the tree\'s own Mini App link. 503 when Telegram refuses', auth: 'session', params: { id: 'uuid' }, body: z.strictObject({ link: z.string().max(200), kind: z.enum(['article', 'video']).optional() }), status: 200,
    response: z.object({ id: z.string(), expirationDate: z.number().int() }), errors: { ...E(400, 'INVALID_BODY'), ...E(400, 'LINK_MISMATCH'), ...E(403, 'NOT_OWNER'), ...E(404, 'NOT_FOUND'), ...E(404, 'NO_VIDEO'), ...E(503, 'SHARE_UNAVAILABLE') } },
  { method: 'get', path: '/v1/trees/by-number/:id', tag: 'guesses', summary: 'Idea 13: a tree by its number; only opted-in, open trees; a miss and an opted-out tree answer the same; 30 searches an hour', auth: 'session', params: { id: 'string' }, status: 200,
    response: z.object({ treeId: z.string().uuid(), title: z.string(), guessCount: z.number().int(), ownerName: z.string().nullable() }), errors: { ...E(400, 'INVALID_ID'), ...E(404, 'NOT_FOUND'), ...E(429, 'RATE_LIMITED') } },
  { method: 'get', path: '/v1/me/friends-trees', tag: 'guesses', summary: 'Idea 37: the trees I answered, and the named people who answered my trees with their own open tree (anonymous answers never appear; limit 50 each)', auth: 'session', status: 200,
    response: z.object({ played: z.array(z.object({ treeId: z.string().uuid(), title: z.string(), myScore: z.number().int(), ownerName: z.string().nullable() })), answeredMe: z.array(z.object({ name: z.string(), score: z.number().int(), treeId: z.string().uuid().nullable() })) }),
    errors: { ...E(401, 'UNAUTHORIZED') } },
  { method: 'get', path: '/v1/trees/:id/ornaments', tag: 'guesses', summary: 'Ornaments (guesses) of a tree, best first', auth: 'session', params: { id: 'uuid' }, query: OrnamentsQuery, status: 200, response: Responses.ornaments,
    errors: { ...E(400, 'INVALID_ID', 'INVALID_QUERY'), ...E(404, 'NOT_FOUND') } },
  { method: 'get', path: '/v1/trees/:treeId/avatars/:guessId', tag: 'guesses', summary: 'Telegram profile photo of a visible guesser on that tree as JPEG; 404 when the guess is not on the tree, the name is hidden, the guesser hid their photo (decision 54, also for the tree\'s owner), a row is deleted or the person has no photo', auth: 'session', params: { treeId: 'uuid', guessId: 'integer' }, status: 200,
    errors: { ...E(400, 'INVALID_ID'), ...E(404, 'NOT_FOUND') } },
  { method: 'get', path: '/v1/leaderboard', tag: 'guesses', summary: 'Board: legacy `scope` (day / region / friends) or `category` (points / gifts / region / friends) x `period` (today / week / all) with the caller\'s own rank in `me`; guessCount = the score of the category', auth: 'session', query: BoardQuery, status: 200, response: Responses.leaderboard, errors: { ...E(400, 'INVALID_QUERY'), ...E(409, 'REGION_REQUIRED') } },
  { method: 'get', path: '/v1/leaderboard/places', tag: 'guesses', summary: 'Night globe (decision 38): per region the ranked trees (alive, listed, score above 0) and their points score, no names or places of people; `me.region` is the caller\'s own region', auth: 'session', status: 200, response: Responses.places },
  { method: 'post', path: '/v1/trees/:id/letters', tag: 'letters', summary: 'Write a wish letter to a tree owner', auth: 'session', params: { id: 'uuid' }, body: LetterBody, status: 201, response: Responses.letterSent,
    errors: { ...E(400, 'INVALID_ID', 'INVALID_BODY'), ...E(403, 'OWN_TREE', 'NOT_OWN_TREE', 'BLOCKED'), ...E(404, 'NOT_FOUND'), ...E(429, 'LETTER_LIMIT_DAY', 'LETTER_LIMIT_TREE') } },
  { method: 'get', path: '/v1/trees/me/letters', tag: 'letters', summary: 'The owner\'s wishes box (closed letters have no text)', auth: 'session', status: 200, response: Responses.letters, errors: E(404, 'NOT_FOUND') },
  { method: 'post', path: '/v1/letters/:id/unlock', tag: 'letters', summary: 'Open one letter early for points', auth: 'session', params: { id: 'integer' }, status: 200, response: Responses.unlock,
    errors: { ...idErr, ...E(403, 'NOT_OWNER'), ...E(404, 'NOT_FOUND'), ...E(409, 'INSUFFICIENT_POINTS', 'SELF_SEALED'), ...E(502, 'PAYMENT_UNAVAILABLE') } },
  { method: 'post', path: '/v1/letters/unlock-all', tag: 'letters', summary: 'Open every closed letter of the box for points (ARCHA.63 M9)', auth: 'session', status: 200, response: Responses.unlockAll,
    errors: { ...E(409, 'INSUFFICIENT_POINTS', 'NOTHING_TO_OPEN'), ...E(502, 'PAYMENT_UNAVAILABLE') } },
  { method: 'post', path: '/v1/letters/:id/unlock-invoice', tag: 'letters', summary: 'A Telegram Stars invoice to open one closed letter early', auth: 'session', params: { id: 'integer' }, status: 201, response: Responses.invoiceLink,
    errors: { ...idErr, ...E(403, 'NOT_OWNER'), ...E(404, 'NOT_FOUND'), ...E(409, 'SELF_SEALED', 'ALREADY_OPEN'), ...E(429, 'TOO_MANY_OPEN_INVOICES'), ...E(502, 'PAYMENT_UNAVAILABLE') } },
  { method: 'post', path: '/v1/letters/unlock-all-invoice', tag: 'letters', summary: 'A Telegram Stars invoice to open every closed letter of the box', auth: 'session', status: 201, response: Responses.invoiceLink,
    errors: { ...E(409, 'NOTHING_TO_OPEN'), ...E(429, 'TOO_MANY_OPEN_INVOICES'), ...E(502, 'PAYMENT_UNAVAILABLE') } },
  { method: 'get', path: '/v1/letters/sent', tag: 'letters', summary: 'The letters the caller wrote (own text included), with recipient, date and status', auth: 'session', status: 200, response: Responses.lettersSent },
  { method: 'get', path: '/v1/letters/status', tag: 'letters', summary: 'Box summary for the chat: counts, state, date it opens, newest hint, limits left', auth: 'session', status: 200, response: Responses.lettersStatus },
  { method: 'get', path: '/v1/letters/targets', tag: 'letters', summary: 'People the caller played with (either direction): who the chat offers to write to', auth: 'session', status: 200, response: Responses.lettersTargets },
  { method: 'post', path: '/v1/letters/:id/block', tag: 'letters', summary: 'The box owner blocks the author of a letter from writing again', auth: 'session', params: { id: 'integer' }, status: 200, response: Responses.lettersBlocked,
    errors: { ...idErr, ...E(404, 'NOT_FOUND'), ...E(409, 'OWN_LETTER') } },
  { method: 'delete', path: '/v1/letters/:id/block', tag: 'letters', summary: 'Lifts that block', auth: 'session', params: { id: 'integer' }, status: 200, response: Responses.lettersBlocked,
    errors: { ...idErr, ...E(404, 'NOT_FOUND'), ...E(409, 'OWN_LETTER') } },
  { method: 'post', path: '/internal/users/:id/letters', tag: 'internal', summary: 'The chat\'s letters: one op per call (status, inbox, sent, targets, write, unlock, unlockAll, invoice, block, delete, link* = letters by link without a tree); same rules as /v1 (bot, HMAC)', auth: 'hmac', params: { id: 'integer' }, body: LettersOp, status: 200, response: Responses.lettersOp,
    errors: { ...E(400, 'INVALID_ID', 'INVALID_BODY'), ...E(401, 'UNAUTHORIZED'), ...E(403, 'OWN_TREE', 'NOT_OWN_TREE', 'BLOCKED', 'NOT_OWNER'), ...E(404, 'NOT_FOUND', 'NO_ACCOUNT', 'LINK_NOT_FOUND'), ...E(409, 'INSUFFICIENT_POINTS', 'SELF_SEALED', 'ALREADY_OPEN', 'NOTHING_TO_OPEN', 'OWN_LETTER', 'LINK_TAKEN', 'OWN_LINK'), ...E(410, 'LINK_EXPIRED'), ...E(422, 'LETTER_TEXT_INVALID', 'TEXT_BLOCKED'), ...E(429, 'LETTER_LIMIT_DAY', 'LETTER_LIMIT_TREE', 'LINK_PENDING_LIMIT', 'TOO_MANY_OPEN_INVOICES'), ...E(502, 'PAYMENT_UNAVAILABLE') } },
  ...(['trees', 'letters', 'guesses'] as const).flatMap((k): Op[] => [
    { method: 'delete', path: `/v1/${k}/:id`, tag: 'content', summary: `Soft-delete a ${k.slice(0, -1)} (idempotent)`, auth: 'session', params: { id: k === 'trees' ? 'uuid' : 'integer' }, status: 200, response: Responses.deleted, errors: { ...idErr, ...E(403, 'FORBIDDEN'), ...E(404, 'NOT_FOUND'), ...(k === 'letters' ? E(409, 'SELF_SEALED', 'ALREADY_OPEN') : {}) } },
    { method: 'post', path: `/v1/${k}/:id/restore`, tag: 'content', summary: `Restore a soft-deleted ${k.slice(0, -1)} inside the window`, auth: 'session', params: { id: k === 'trees' ? 'uuid' : 'integer' }, status: 200, response: Responses.restored,
      errors: { ...idErr, ...E(403, 'FORBIDDEN', 'REMOVED_BY_MODERATION'), ...E(404, 'NOT_FOUND'), ...E(409, 'RESTORE_CONFLICT'), ...E(410, 'RESTORE_EXPIRED') } },
  ]),
  { method: 'post', path: '/v1/reports', tag: 'moderation', summary: 'Report a user, tree, letter, question or secret', auth: 'session', body: ReportBody, status: 201, response: Responses.reportCreated, errors: { ...E(400, 'INVALID_BODY', 'BAD_KIND'), ...E(409, 'ALREADY_EXISTS') } },
  { method: 'post', path: '/v1/content-reports', tag: 'moderation', summary: 'Report an error in a question, a translation, a bot text or the result of the caller\'s own AI job (idempotent per reporter and target; created=false when the same report is already open)', auth: 'session', body: ContentReportBody, status: 201, response: Responses.contentReportCreated,
    errors: { ...E(400, 'INVALID_BODY', 'INVALID_JSON'), ...E(404, 'NOT_FOUND'), ...E(429, 'RATE_LIMITED') } },
  { method: 'post', path: '/v1/admin/moderation', tag: 'moderation', summary: 'Record a moderation decision (staff only, enforced in the database)', auth: 'staff', body: Action, status: 201, response: Responses.moderationDone,
    errors: { ...E(400, 'INVALID_BODY', 'BAD_KIND', 'BAD_MODERATION_TARGET'), ...E(403, 'NOT_MODERATOR'), ...E(404, 'TARGET_NOT_FOUND'), ...E(409, 'REPORT_NOT_OPEN') } },
  { method: 'get', path: '/v1/admin/reports', tag: 'moderation', summary: 'Open reports', auth: 'staff', status: 200, response: Responses.reports, errors: E(403, 'FORBIDDEN') },
  { method: 'get', path: '/v1/admin/appeals', tag: 'moderation', summary: 'Appeals by status', auth: 'staff', query: ListQuery, status: 200, response: Responses.appeals, errors: { ...E(400, 'INVALID_QUERY'), ...E(403, 'FORBIDDEN') } },
  { method: 'post', path: '/v1/admin/appeals/:id/decision', tag: 'moderation', summary: 'Accept or reject an appeal (staff only, enforced in the database)', auth: 'staff', params: { id: 'integer' }, body: Decision, status: 200, response: Responses.decision,
    errors: { ...E(400, 'INVALID_ID', 'INVALID_BODY'), ...E(403, 'NOT_MODERATOR'), ...E(404, 'APPEAL_NOT_FOUND'), ...E(409, 'APPEAL_ALREADY_DECIDED') } },
  { method: 'get', path: '/v1/me/moderation', tag: 'moderation', summary: 'Decisions that affect the caller (a banned user may call this)', auth: 'session', status: 200, response: Responses.myModeration },
  { method: 'post', path: '/v1/moderation/:id/appeal', tag: 'moderation', summary: 'Appeal a decision (a banned user may call this)', auth: 'session', params: { id: 'integer' }, body: Appeal, status: 201, response: Responses.appealFiled,
    errors: { ...E(400, 'INVALID_ID', 'INVALID_BODY'), ...E(403, 'APPEAL_FORBIDDEN'), ...E(404, 'APPEAL_NOT_FOUND'), ...E(409, 'APPEAL_EXISTS', 'APPEAL_NOT_APPEALABLE'), ...E(410, 'APPEAL_WINDOW_CLOSED') } },
  { method: 'post', path: '/v1/me/deletion', tag: 'account', summary: 'Request account deletion (14-day grace)', auth: 'session', status: 202, response: Responses.deletionRequested },
  { method: 'get', path: '/v1/me/deletion', tag: 'account', summary: 'Status of the latest deletion request', auth: 'session', status: 200, response: Responses.deletionStatus },
  { method: 'delete', path: '/v1/me/deletion', tag: 'account', summary: 'Cancel a deletion inside the grace period', auth: 'session', status: 200, response: Responses.deletionCancelled, errors: E(404, 'NOT_FOUND') },
  { method: 'post', path: '/v1/me/export', tag: 'account', summary: 'Request a data export (one per 24 h)', auth: 'session', status: 202, response: Responses.exportRequested, errors: E(429, 'EXPORT_RATE_LIMIT') },
  { method: 'get', path: '/v1/me/export', tag: 'account', summary: 'The caller\'s exports', auth: 'session', status: 200, response: Responses.exports },
  { method: 'get', path: '/v1/me/export/:id/download', tag: 'account', summary: 'Download a ready export (JSON file)', auth: 'session', params: { id: 'uuid' }, status: 200,
    errors: { ...idErr, ...E(404, 'NOT_FOUND'), ...E(409, 'NOT_READY'), ...E(410, 'EXPORT_EXPIRED'), ...E(503, 'NOT_CONFIGURED') } },
  { method: 'post', path: '/v1/me/export/:id/send', tag: 'account', summary: 'Send a ready export to the caller\'s bot chat as a ZIP (archajon-data.json and README.txt, decision 90, B4)', auth: 'session', params: { id: 'uuid' }, status: 200, response: Responses.exportSent,
    errors: { ...idErr, ...E(404, 'NOT_FOUND'), ...E(409, 'NOT_READY', 'BOT_CHAT_UNAVAILABLE'), ...E(410, 'EXPORT_EXPIRED'), ...E(429, 'RATE_LIMITED'), ...E(502, 'SEND_FAILED'), ...E(503, 'NOT_CONFIGURED') } },
  { method: 'post', path: '/v1/link-letters', tag: 'letters', summary: 'Write a letter by link (decision 97): text 10-500 characters, no links; the answer has the code of the link', auth: 'session', body: LinkLetterBody, status: 201, response: Responses.linkLetterCreated,
    errors: { ...E(400, 'INVALID_BODY'), ...E(422, 'TOO_SHORT', 'TOO_LONG', 'HAS_LINK', 'TEXT_BLOCKED'), ...E(429, 'LETTER_LIMIT_DAY', 'LINK_PENDING_LIMIT'), ...E(503, 'FEATURE_PAUSED') } },
  { method: 'get', path: '/v1/link-letters', tag: 'letters', summary: 'My letters by link: the ones I sent and the ones I received', auth: 'session', status: 200, response: Responses.linkLetters },
  { method: 'post', path: '/v1/link-letters/:id/reminder', tag: 'letters', summary: 'Greeting: the recipient asks for a reminder when it opens (only the recipient, only while sealed, once)', auth: 'session', params: { id: 'integer' }, status: 200, errors: idErr },
  { method: 'post', path: '/v1/compat', tag: 'compat', summary: 'Moslik testi: open an invite (a test waiting for its partner); the partner opens the link', auth: 'session', status: 201, response: Responses.compatCreated,
    errors: { ...E(409, 'TOO_MANY_OPEN'), ...E(429, 'RATE_LIMITED') } },
  { method: 'get', path: '/v1/compat', tag: 'compat', summary: 'My compatibility tests, newest first (20)', auth: 'session', status: 200, response: Responses.compatList },
  { method: 'get', path: '/v1/compat/:id', tag: 'compat', summary: 'One test I am in: state, my answers, the partner\'s progress, and the result when done', auth: 'session', params: { id: 'uuid' }, status: 200, response: Responses.compatDetail,
    errors: { ...idErr, ...E(404, 'NOT_FOUND') } },
  { method: 'post', path: '/v1/compat/:id/join', tag: 'compat', summary: 'Join an invite as the second person', auth: 'session', params: { id: 'uuid' }, status: 200, response: Responses.compatJoined,
    errors: { ...idErr, ...E(404, 'NOT_FOUND'), ...E(409, 'OWN_INVITE', 'ALREADY_JOINED'), ...E(410, 'EXPIRED') } },
  { method: 'post', path: '/v1/compat/:id/answers', tag: 'compat', summary: 'Answer one of the ten questions about myself (0 = definitely A ... 3 = definitely B); each answer is final', auth: 'session', params: { id: 'uuid' }, body: CompatAnswerDoc, status: 200, response: Responses.compatAnswered,
    errors: { ...idErr, ...E(400, 'INVALID_BODY'), ...E(404, 'NOT_FOUND'), ...E(409, 'NOT_ANSWERING', 'ALREADY_ANSWERED'), ...E(410, 'EXPIRED') } },
  { method: 'post', path: '/v1/groups/:chatId/secrets', tag: 'secrets', summary: 'Post an anonymous secret in a group the bot confirmed the caller is in', auth: 'session', params: { chatId: 'integer' }, body: SecretBody, status: 201, response: Responses.secretCreated,
    errors: { ...E(400, 'INVALID_ID', 'INVALID_BODY'), ...E(403, 'NOT_MEMBER'), ...E(404, 'FEATURE_OFF'), ...E(429, 'RATE_LIMITED') } },
  { method: 'get', path: '/v1/groups/:chatId/secrets', tag: 'secrets', summary: 'Open secrets of a group: never the author while the round is open; my own guess; the author once the round (24 h) is over', auth: 'session', params: { chatId: 'integer' }, status: 200, response: Responses.secrets,
    errors: { ...idErr, ...E(403, 'NOT_MEMBER'), ...E(404, 'FEATURE_OFF') } },
  { method: 'get', path: '/v1/groups/:chatId/members', tag: 'secrets', summary: 'The current members of a group to choose from when guessing (names and ids only)', auth: 'session', params: { chatId: 'integer' }, status: 200, response: Responses.groupMembers,
    errors: { ...idErr, ...E(403, 'NOT_MEMBER'), ...E(404, 'FEATURE_OFF') } },
  { method: 'post', path: '/v1/groups/:chatId/secrets/:id/guess', tag: 'secrets', summary: 'Kim bu?: guess who wrote a secret (once per person and secret, final); the answer says only whether my guess was right', auth: 'session', params: { chatId: 'integer', id: 'uuid' }, body: z.object({ guessedUserId: z.number().int().positive() }), status: 201, response: Responses.secretGuess,
    errors: { ...idErr, ...E(400, 'INVALID_BODY'), ...E(403, 'NOT_MEMBER'), ...E(404, 'FEATURE_OFF', 'NOT_FOUND'), ...E(409, 'OWN_SECRET', 'ALREADY_GUESSED'), ...E(410, 'ROUND_OVER'), ...E(422, 'GUESS_NOT_MEMBER'), ...E(429, 'RATE_LIMITED') } },
  { method: 'post', path: '/v1/invoices', tag: 'billing', summary: 'Ask the ledger for a Stars invoice link (price is the ledger\'s)', auth: 'session', body: InvoiceBody, status: 201, response: Responses.invoice,
    errors: { ...E(400, 'INVALID_BODY'), ...E(404, 'NOT_FOUND', 'UNKNOWN_ITEM'), ...E(422, 'GIFT_TARGET_REQUIRED', 'GIFT_TO_SELF'), ...E(429, 'TOO_MANY_OPEN_INVOICES'), ...E(502, 'PAYMENT_UNAVAILABLE') } },
  { method: 'get', path: '/v1/me/transactions', tag: 'billing', summary: 'The caller\'s points history, newest first, keyset pagination (cursor = nextCursor of the previous page); chargeId is set on purchases', auth: 'session', query: EntriesQuery, status: 200, response: Responses.transactions, errors: { ...E(400, 'INVALID_QUERY'), ...E(502, 'PAYMENT_UNAVAILABLE') } },
  { method: 'get', path: '/v1/me/daily', tag: 'retention', summary: 'Daily gift, streak and today\'s three tasks with progress computed from confirmed events (user-local day)', auth: 'session', status: 200, response: Responses.daily, errors: E(404, 'NOT_FOUND') },
  { method: 'post', path: '/v1/me/daily/gift', tag: 'retention', summary: 'Claim today\'s gift (once per user-local day; streak bonus at milestones). paid=false means the ledger booking is pending and retried by the worker', auth: 'session', status: 201, response: Responses.giftClaimed,
    errors: { ...E(404, 'NOT_FOUND', 'FEATURE_OFF'), ...E(409, 'ALREADY_CLAIMED', 'TREE_REQUIRED'), ...E(429, 'CLAIM_TOO_SOON', 'RATE_LIMITED') } },
  { method: 'post', path: '/v1/me/daily/tasks/claim', tag: 'retention', summary: 'Claim one of today\'s tasks once it is complete (progress is re-read on the server)', auth: 'session', body: TaskClaimBody, status: 201, response: Responses.taskClaimed,
    errors: { ...E(400, 'INVALID_JSON', 'INVALID_BODY'), ...E(404, 'NOT_FOUND', 'FEATURE_OFF', 'TASK_NOT_TODAY'), ...E(409, 'ALREADY_CLAIMED', 'TASK_INCOMPLETE'), ...E(429, 'CLAIM_TOO_SOON', 'RATE_LIMITED') } },
  { method: 'get', path: '/v1/me/notifications', tag: 'retention', summary: 'Notifications centre: daily gift and finished tasks waiting, a friend guessed, a new letter, a new tier of places (25, 40), a better rank, app news. Newest first, at most 50 stored items', auth: 'session', status: 200, response: Responses.notifications },
  { method: 'get', path: '/v1/me/notification-prefs', tag: 'retention', summary: 'Decisions 98 and 100: the three push switches (friend answers, new letters, reminders); on by default; transactional pushes are never muted', auth: 'session', status: 200, response: Responses.notificationPrefs, errors: E(401, 'UNAUTHORIZED') },
  { method: 'put', path: '/v1/me/notification-prefs', tag: 'retention', summary: 'Decision 98: change one or both push switches; the bot checks them again before it sends a queued push', auth: 'session', body: NotificationPrefs, status: 200, response: Responses.notificationPrefs, errors: E(400, 'INVALID_JSON', 'INVALID_BODY') },
  { method: 'post', path: '/v1/me/notifications/read', tag: 'retention', summary: 'Notifications: mark every visible item as read ("Hammasini o\'qilgan deb belgilash"); the rewards stay pending until claimed', auth: 'session', status: 200, response: Responses.ok },
  { method: 'post', path: '/v1/me/notifications/:id/read', tag: 'retention', summary: 'Notifications: mark one item read (id e<n> or n<n>). Another person\'s item or an unknown id is 404 and marks nothing', auth: 'session', params: { id: 'string' }, status: 200, response: Responses.ok, errors: { ...E(400, 'INVALID_ID'), ...E(404, 'NOT_FOUND') } },
  { method: 'get', path: '/v1/me/referrals', tag: 'retention', summary: 'Referral numbers for the caller: opened, joined, guessed, tree levels of those who joined, ledger rewards. Counts only', auth: 'session', status: 200, response: Responses.referrals },
  { method: 'get', path: '/v1/me/balance', tag: 'billing', summary: 'Points balance', auth: 'session', status: 200, response: Responses.balance, errors: E(502, 'PAYMENT_UNAVAILABLE') },
  { method: 'get', path: '/v1/me/entitlements', tag: 'billing', summary: 'Pro status and owned items', auth: 'session', status: 200, response: Responses.entitlements, errors: E(502, 'PAYMENT_UNAVAILABLE') },
  { method: 'post', path: '/v1/me/promo', tag: 'billing', summary: 'Redeem a promo code', auth: 'session', body: PromoBody, status: 200, response: Responses.promo,
    errors: { ...E(400, 'INVALID_BODY'), ...E(403, 'PROMO_REGION'), ...E(404, 'PROMO_INVALID'), ...E(409, 'PROMO_EXHAUSTED'), ...E(429, 'EARN_LIMIT'), ...E(502, 'PAYMENT_UNAVAILABLE') } },
  { method: 'post', path: '/v1/me/transfers', tag: 'billing', summary: 'Gift points to another user', auth: 'session', body: TransferBody, status: 200, response: Responses.transfer,
    errors: { ...E(400, 'INVALID_BODY'), ...E(404, 'NOT_FOUND'), ...E(409, 'INSUFFICIENT_POINTS'), ...E(422, 'TRANSFER_SELF'), ...E(429, 'TRANSFER_DAILY_LIMIT'), ...E(502, 'PAYMENT_UNAVAILABLE') } },
  { method: 'post', path: '/v1/me/refund-requests', tag: 'billing', summary: 'Ask for a refund of an unspent points pack (an admin decides)', auth: 'session', body: RefundBody, status: 201, response: Responses.refundRequest,
    errors: { ...E(400, 'INVALID_BODY'), ...E(404, 'PAYMENT_NOT_FOUND'), ...E(409, 'NOT_REFUNDABLE', 'REFUND_WINDOW_CLOSED', 'POINTS_USED', 'ALREADY_REQUESTED'), ...E(502, 'PAYMENT_UNAVAILABLE') } },
  { method: 'get', path: '/v1/me/payments', tag: 'billing', summary: 'The caller\'s paid, not yet refunded points packs, newest first, keyset pagination; ids only (the refund request names a payment by id, the charge id is never returned)', auth: 'session', query: EntriesQuery, status: 200, response: Responses.payments, errors: { ...E(400, 'INVALID_QUERY'), ...E(502, 'PAYMENT_UNAVAILABLE') } },
  { method: 'delete', path: '/v1/me/subscription', tag: 'billing', summary: 'Stop Pro auto-renewal', auth: 'session', status: 200, response: Responses.subscription, errors: { ...E(404, 'NO_ACTIVE_SUBSCRIPTION'), ...E(502, 'PAYMENT_UNAVAILABLE') } },
  { method: 'get', path: '/v1/admin/actions', tag: 'admin', summary: 'The admin actions the caller\'s role may run (ARCHA.30)', auth: 'staff', status: 200, response: Responses.adminActions, errors: E(403, 'FORBIDDEN') },
  { method: 'post', path: '/v1/admin/actions', tag: 'admin', summary: 'Run, prepare, confirm or cancel one admin action: role x action permission, reason, two-step for high risk, audit and view log (ARCHA.30)', auth: 'staff', body: AdminActionBody, status: 200, response: Responses.adminResult,
    errors: { ...E(400, 'INVALID_BODY', 'REASON_REQUIRED'), ...E(403, 'FORBIDDEN', 'NOT_REPORTED'), ...E(404, 'UNKNOWN_ACTION', 'NOT_FOUND'), ...E(409, 'CONFIRM_INVALID', 'TARGET_IS_STAFF', 'LAST_OWNER', 'PRICES_VERSION_MISMATCH', 'ALREADY_EXISTS'), ...E(429, 'LIMIT_REACHED'), ...E(502, 'PAYMENT_UNAVAILABLE'), ...E(503, 'NOT_CONFIGURED') } },
  { method: 'post', path: '/internal/admin/actions', tag: 'internal', summary: 'The owner\'s bot runs an admin action (HMAC; the API reads the actor\'s role itself and lets only an owner through this door)', auth: 'hmac', body: InternalAdminBody, status: 200, response: Responses.adminResult,
    errors: { ...E(400, 'INVALID_BODY', 'REASON_REQUIRED'), ...E(401, 'UNAUTHORIZED'), ...E(403, 'FORBIDDEN', 'NOT_REPORTED'), ...E(404, 'UNKNOWN_ACTION', 'NOT_FOUND'), ...E(409, 'CONFIRM_INVALID', 'TARGET_IS_STAFF', 'LAST_OWNER', 'PRICES_VERSION_MISMATCH'), ...E(429, 'LIMIT_REACHED'), ...E(502, 'PAYMENT_UNAVAILABLE'), ...E(503, 'NOT_CONFIGURED') } },
  { method: 'get', path: '/internal/maintenance', tag: 'internal', summary: 'Is the maintenance switch (ui.maintenance) on? The bot asks before a Stars payment is let through (bot, HMAC)', auth: 'hmac', status: 200, response: z.object({ on: z.boolean() }), errors: { ...E(401, 'UNAUTHORIZED') } },
  { method: 'get', path: '/internal/users/:id/tree', tag: 'internal', summary: 'Tree summary of a user (bot, HMAC)', auth: 'hmac', params: { id: 'integer' }, status: 200, response: Responses.treeSummaryOwn, errors: { ...E(400, 'INVALID_ID'), ...E(401, 'UNAUTHORIZED'), ...E(404, 'NOT_FOUND') } },
  { method: 'put', path: '/internal/channel-trees/:chatId', tag: 'internal', summary: 'Idea 44 (bot, HMAC): a channel tied to the admin\'s own tree; the bot has checked the admin and its posting right on Telegram. The first admin keeps the channel', auth: 'hmac', params: { chatId: 'string' }, body: z.strictObject({ ownerId: z.number().int().positive() }), status: 200,
    response: z.object({ channelId: z.number().int(), treeId: z.string().uuid() }), errors: { ...E(400, 'INVALID_ID'), ...E(400, 'INVALID_BODY'), ...E(404, 'NO_TREE'), ...E(409, 'CHANNEL_TAKEN') } },
  { method: 'post', path: '/internal/find-number', tag: 'internal', summary: 'Idea 13 (bot, HMAC): a tree by its number for the person named in the signed body; the same 30-an-hour limit as the Mini App; result found / notfound / limited', auth: 'hmac', body: z.strictObject({ uid: z.number().int().positive(), n: z.string().regex(/^\d{6}$/) }), status: 200,
    response: z.union([z.object({ result: z.literal('found'), tree: z.object({ treeId: z.string().uuid(), title: z.string(), guessCount: z.number().int(), ownerName: z.string().nullable() }) }), z.object({ result: z.literal('notfound') }), z.object({ result: z.literal('limited') })]),
    errors: { ...E(400, 'INVALID_BODY'), ...E(401, 'UNAUTHORIZED') } },
  { method: 'get', path: '/internal/guest-trees/:token', tag: 'internal', summary: 'Guest play (bot, HMAC): the tree and the owner\'s public name behind a valid, unexpired p_ token; nothing is written', auth: 'hmac', status: 200, response: z.object({ treeId: z.string().uuid(), title: z.string(), ownerName: z.string().nullable() }), errors: { ...E(401, 'UNAUTHORIZED'), ...E(404, 'NOT_FOUND') } },
  { method: 'get', path: '/internal/trees/:id', tag: 'internal', summary: 'Tree summary by id (bot, HMAC)', auth: 'hmac', params: { id: 'uuid' }, status: 200, response: Responses.treeSummary, errors: { ...E(400, 'INVALID_ID'), ...E(401, 'UNAUTHORIZED'), ...E(404, 'NOT_FOUND') } },
  { method: 'post', path: '/internal/groups/:chatId/members', tag: 'internal', summary: 'The bot saw a person join or leave a group (HMAC)', auth: 'hmac', params: { chatId: 'integer' }, body: Member, status: 200, response: Responses.ok,
    errors: { ...E(400, 'INVALID_ID', 'INVALID_BODY'), ...E(401, 'UNAUTHORIZED') } },
  { method: 'get', path: '/internal/users/:id/status', tag: 'internal', summary: 'Ban, language and notification switch of a user, without creating one (bot, HMAC)', auth: 'hmac', params: { id: 'integer' }, status: 200, response: Responses.userStatus, errors: { ...E(400, 'INVALID_ID'), ...E(401, 'UNAUTHORIZED') } },
  { method: 'post', path: '/internal/users/:id/language', tag: 'internal', summary: 'The language the person chose in the bot (HMAC; updated=false when the person has no account yet)', auth: 'hmac', params: { id: 'integer' }, body: LanguageBody, status: 200, response: Responses.updated, errors: { ...E(400, 'INVALID_ID', 'INVALID_BODY'), ...E(401, 'UNAUTHORIZED') } },
  { method: 'post', path: '/internal/users/:id/notifications', tag: 'internal', summary: '/stop and turn-back-on: the notification master switch (HMAC; updated=false when the person has no account yet)', auth: 'hmac', params: { id: 'integer' }, body: NotificationsBody, status: 200, response: Responses.updated, errors: { ...E(400, 'INVALID_ID', 'INVALID_BODY'), ...E(401, 'UNAUTHORIZED') } },
  { method: 'post', path: '/internal/users/:id/friend-mode', tag: 'internal', summary: 'Idea 47: how friend answers arrive (each / digest / off), from the buttons under a friend-answer push (HMAC; updated=false without an account)', auth: 'hmac', params: { id: 'integer' }, body: FriendModeBody, status: 200, response: Responses.updated, errors: { ...E(400, 'INVALID_ID', 'INVALID_BODY'), ...E(401, 'UNAUTHORIZED') } },
  { method: 'post', path: '/internal/users/:id/source', tag: 'internal', summary: 'The first marketing source of a person, from /start src_<code> (bot, HMAC; recorded=false when the person already has one; no account needed)', auth: 'hmac', params: { id: 'integer' }, body: SourceBody, status: 200, response: Responses.sourceRecorded, errors: { ...E(400, 'INVALID_ID', 'INVALID_BODY'), ...E(401, 'UNAUTHORIZED') } },
  { method: 'get', path: '/internal/stats/players', tag: 'internal', summary: 'Real players: people with a personal tree, not deleted (bot, HMAC; the bot shows it above 1 000 and caches it)', auth: 'hmac', status: 200, response: z.object({ players: z.number().int().nonnegative() }), errors: { ...E(401, 'UNAUTHORIZED') } },
  // ARCHA.61: the chat card (bot, HMAC)
  { method: 'get', path: '/internal/users/:id/card', tag: 'internal', summary: 'What the chat card needs to know about a person: Pro, the premium designs they own, whether the first animation is still free (bot, HMAC)', auth: 'hmac', params: { id: 'integer' }, status: 200, response: Responses.cardState, errors: { ...E(400, 'INVALID_ID'), ...E(401, 'UNAUTHORIZED'), ...E(502, 'PAYMENT_UNAVAILABLE') } },
  { method: 'post', path: '/internal/users/:id/card/unlock', tag: 'internal', summary: 'A Stars invoice link for the pack that opens EVERY premium card design (12 Stars, owned for good once paid; bot, HMAC)', auth: 'hmac', params: { id: 'integer' }, body: UnlockBody, status: 200, response: Responses.cardUnlock, errors: { ...E(400, 'INVALID_ID', 'INVALID_BODY'), ...E(401, 'UNAUTHORIZED'), ...E(404, 'UNKNOWN_ITEM'), ...E(409, 'ALREADY_OWNED'), ...E(502, 'PAYMENT_UNAVAILABLE') } },
  { method: 'post', path: '/internal/users/:id/card/unlock-points', tag: 'internal', summary: 'ARCHA.64: every premium card design for points (3 points through the ledger; the key is the person\'s press; bot, HMAC)', auth: 'hmac', params: { id: 'integer' }, body: UnlockPointsBody, status: 200, response: z.object({ charged: z.number().int(), balance: z.number().int(), duplicate: z.boolean() }), errors: { ...E(400, 'INVALID_ID', 'INVALID_BODY'), ...E(401, 'UNAUTHORIZED'), ...E(409, 'INSUFFICIENT_POINTS', 'ALREADY_OWNED'), ...E(502, 'PAYMENT_UNAVAILABLE') } },
  { method: 'post', path: '/internal/users/:id/card/pack-invoice', tag: 'internal', summary: 'ARCHA.64: a Stars invoice link for a small points pack of the card flow (the animation: 8 Stars -> 2 points; the ledger credits after the verified payment; bot, HMAC)', auth: 'hmac', params: { id: 'integer' }, body: PackInvoiceBody, status: 200, response: Responses.cardUnlock, errors: { ...E(400, 'INVALID_ID', 'INVALID_BODY'), ...E(401, 'UNAUTHORIZED'), ...E(404, 'UNKNOWN_ITEM'), ...E(429, 'TOO_MANY_OPEN_INVOICES'), ...E(502, 'PAYMENT_UNAVAILABLE') } },
  { method: 'post', path: '/internal/users/:id/card/selfie', tag: 'internal', summary: 'ARCHA.64 K7: store the selfie of an AI portrait (base64 JPEG or PNG up to 3 MB, real type checked; the API names the file; bot, HMAC)', auth: 'hmac', params: { id: 'integer' }, body: SelfieBody, status: 201, response: z.object({ ref: z.string() }), errors: { ...E(400, 'INVALID_ID', 'INVALID_BODY'), ...E(401, 'UNAUTHORIZED'), ...E(413, 'PAYLOAD_TOO_LARGE'), ...E(422, 'NOT_AN_IMAGE', 'FILE_TOO_LARGE'), ...E(429, 'RATE_LIMITED'), ...E(503, 'NOT_CONFIGURED') } },
  { method: 'post', path: '/internal/users/:id/card/portrait', tag: 'internal', summary: 'ARCHA.64 K7: start an AI portrait from the person\'s own stored selfie (6 points through the ledger, idempotent on the key; bot, HMAC)', auth: 'hmac', params: { id: 'integer' }, body: PortraitBody, status: 202, response: z.object({ jobId: z.string().uuid(), created: z.boolean(), charged: z.number().int() }), errors: { ...E(400, 'INVALID_ID', 'INVALID_BODY'), ...E(401, 'UNAUTHORIZED'), ...E(404, 'NOT_FOUND'), ...E(409, 'INSUFFICIENT_POINTS', 'JOB_KEY_REUSED'), ...E(422, 'TEXT_BLOCKED'), ...E(429, 'RATE_LIMITED'), ...E(502, 'PAYMENT_UNAVAILABLE'), ...E(503, 'NOT_CONFIGURED') } },
  { method: 'post', path: '/internal/users/:id/card/jobs', tag: 'internal', summary: 'Start a card picture (free), the lettering collage (free), the free watermarked sample of the animation, an animation (first free, 2 points, Pro unlimited) or an AI wish (3 free a day, then 1 point): idempotent on idempotencyKey (bot, HMAC)', auth: 'hmac', params: { id: 'integer' }, body: CardJobBody, status: 202, response: Responses.jobAccepted, errors: { ...E(400, 'INVALID_ID', 'INVALID_BODY'), ...E(401, 'UNAUTHORIZED'), ...E(403, 'DESIGN_LOCKED'), ...E(409, 'INSUFFICIENT_POINTS', 'JOB_KEY_REUSED'), ...E(422, 'TEXT_BLOCKED'), ...E(429, 'RATE_LIMITED'), ...E(502, 'PAYMENT_UNAVAILABLE') } },
  { method: 'get', path: '/internal/users/:id/card/jobs/:jobId', tag: 'internal', summary: 'State of one of the person\'s card jobs; a finished AI wish is checked against the text blocklist (state rejected, its point refunded when `key` is the idempotency key; bot, HMAC)', auth: 'hmac', params: { id: 'integer', jobId: 'uuid' }, query: StatusQuery, status: 200, response: Responses.cardJob, errors: { ...E(400, 'INVALID_ID', 'INVALID_QUERY'), ...E(401, 'UNAUTHORIZED'), ...E(404, 'NOT_FOUND') } },
  { method: 'get', path: '/internal/users/:id/card/jobs/:jobId/file', tag: 'internal', summary: 'The finished picture or clip of one of the person\'s card jobs (bot, HMAC)', auth: 'hmac', params: { id: 'integer', jobId: 'uuid' }, status: 200, errors: { ...E(400, 'INVALID_ID'), ...E(401, 'UNAUTHORIZED'), ...E(404, 'NOT_FOUND'), ...E(503, 'NOT_CONFIGURED') } },
  { method: 'post', path: '/internal/group-game/questions', tag: 'internal', summary: 'Decision 81: one question per round of the group game (the person\'s own tree question when they have a tree, else the bank in the group language); no answers leave (bot, HMAC)', auth: 'hmac', body: GroupGameQuestionsBody, status: 200,
    response: z.object({ questions: z.array(z.object({ body: z.string(), options: z.array(z.string()).length(4), own: z.boolean() })) }), errors: { ...E(400, 'INVALID_BODY'), ...E(401, 'UNAUTHORIZED'), ...E(503, 'NOT_CONFIGURED') } },
  { method: 'post', path: '/internal/group-game/reward', tag: 'internal', summary: 'Decision 81: books 5/3/1 points (ledger reason group_game, key groupgame:<game>:<person>) for a place of a finished group game; refused = the ledger\'s daily limit or a banned person (bot, HMAC)', auth: 'hmac', body: GroupGameRewardBody, status: 200,
    response: z.object({ status: z.enum(['paid', 'duplicate', 'refused']), balance: z.number().int().optional(), hasAccount: z.boolean() }), errors: { ...E(400, 'INVALID_BODY'), ...E(401, 'UNAUTHORIZED'), ...E(502, 'PAYMENT_UNAVAILABLE') } },
  { method: 'get', path: '/internal/users/:id/points', tag: 'internal', summary: 'ARCHA.62: the points home screen of the bot: balance, what friends brought, Pro (HMAC; the ledger decides)', auth: 'hmac', params: { id: 'integer' }, status: 200,
    response: z.object({ balance: z.number().int(), referral: z.object({ count: z.number().int(), points: z.number().int() }), pro: z.object({ active: z.boolean(), until: z.string().nullable() }) }), errors: { ...E(400, 'INVALID_ID'), ...E(401, 'UNAUTHORIZED'), ...E(502, 'PAYMENT_UNAVAILABLE') } },
  { method: 'post', path: '/internal/users/:id/points/spend', tag: 'internal', summary: 'ARCHA.62: spend points on Pro (30 days = 60 points) or one of the two all-designs packs from the bot chat; the ledger prices, books and replays by key (HMAC)', auth: 'hmac', params: { id: 'integer' }, body: PointsSpendBody, status: 200,
    response: z.object({ charged: z.number().int(), balance: z.number().int(), duplicate: z.boolean(), proUntil: z.string().nullable() }),
    errors: { ...E(400, 'INVALID_ID', 'INVALID_BODY'), ...E(401, 'UNAUTHORIZED'), ...E(404, 'UNKNOWN_ITEM'), ...E(409, 'INSUFFICIENT_POINTS', 'ALREADY_OWNED', 'PRO_SUBSCRIPTION_ACTIVE', 'KEY_REUSED'), ...E(502, 'PAYMENT_UNAVAILABLE') } },
  { method: 'post', path: '/internal/users/:id/points/invoice', tag: 'internal', summary: 'ARCHA.62: a Telegram Stars invoice link for one of the five points packs; points are credited only after the verified payment (HMAC)', auth: 'hmac', params: { id: 'integer' }, body: PointsInvoiceBody, status: 200,
    response: z.object({ link: z.string(), stars: z.number().int(), points: z.number().int() }),
    errors: { ...E(400, 'INVALID_ID', 'INVALID_BODY'), ...E(401, 'UNAUTHORIZED'), ...E(404, 'UNKNOWN_ITEM'), ...E(429, 'TOO_MANY_OPEN_INVOICES'), ...E(502, 'PAYMENT_UNAVAILABLE') } },
  { method: 'post', path: '/internal/users/:id/points/transfer', tag: 'internal', summary: 'ARCHA.62: a gift of points to the friend picked with Telegram\'s user picker, 50 a day, through the ledger (HMAC)', auth: 'hmac', params: { id: 'integer' }, body: PointsTransferBody, status: 200,
    response: z.object({ balance: z.number().int(), duplicate: z.boolean() }),
    errors: { ...E(400, 'INVALID_ID', 'INVALID_BODY'), ...E(401, 'UNAUTHORIZED'), ...E(404, 'NOT_FOUND'), ...E(409, 'INSUFFICIENT_POINTS'), ...E(422, 'TRANSFER_SELF'), ...E(429, 'TRANSFER_DAILY_LIMIT'), ...E(502, 'PAYMENT_UNAVAILABLE') } },
  { method: 'post', path: '/internal/users/:id/gifts', tag: 'internal', summary: 'decision 92 A: a gift link for a friend; the points are held now, the first other person to claim gets them (bot, HMAC)', auth: 'hmac', params: { id: 'integer' }, body: GiftBody, status: 200,
    response: z.object({ code: z.string(), expiresAt: z.string(), balance: z.number().int(), duplicate: z.boolean() }),
    errors: { ...E(400, 'INVALID_ID', 'INVALID_BODY'), ...E(401, 'UNAUTHORIZED'), ...E(409, 'INSUFFICIENT_POINTS'), ...E(429, 'TRANSFER_DAILY_LIMIT'), ...E(502, 'PAYMENT_UNAVAILABLE') } },
  { method: 'post', path: '/internal/users/:id/gifts/:code/claim', tag: 'internal', summary: 'decision 92 A: the friend claims a gift link; one claim per link, never by its sender (bot, HMAC)', auth: 'hmac', params: { id: 'integer', code: 'string' }, status: 200,
    response: z.object({ amount: z.number().int(), balance: z.number().int(), duplicate: z.boolean() }),
    errors: { ...E(400, 'INVALID_ID'), ...E(401, 'UNAUTHORIZED'), ...E(404, 'NOT_FOUND', 'GIFT_NOT_FOUND'), ...E(409, 'GIFT_CLAIMED'), ...E(410, 'GIFT_EXPIRED'), ...E(422, 'GIFT_SELF'), ...E(502, 'PAYMENT_UNAVAILABLE') } },
  { method: 'get', path: '/internal/gifts/:code', tag: 'internal', summary: 'decision 92 A: what a gift link is worth and whether it is still open (bot, HMAC)', auth: 'hmac', params: { code: 'string' }, status: 200,
    response: z.object({ amount: z.number().int(), status: z.enum(['open', 'claimed', 'expired']), expiresAt: z.string(), fromUserId: z.number().int(), toUserId: z.number().int().nullable() }),
    errors: { ...E(400, 'INVALID_ID'), ...E(401, 'UNAUTHORIZED'), ...E(404, 'GIFT_NOT_FOUND') } },
  { method: 'get', path: '/v1/me/gifts', tag: 'billing', summary: 'Decision 53: the gifts on the caller\'s own tree (newest first, at most 50) with the caller\'s reply to each; the sender is never in the answer', auth: 'session', status: 200, response: Responses.gifts },
  { method: 'post', path: '/v1/me/gifts/:id/reply', tag: 'billing', summary: 'Decision 53: the receiver answers a gift once, 1-200 characters, checked against the text blocklist; the sender gets a chat notification (kind gift_reply) and is never revealed to the receiver', auth: 'session', params: { id: 'uuid' }, body: GiftReplyBody, status: 201, response: Responses.giftReplied,
    errors: { ...E(400, 'INVALID_ID', 'INVALID_BODY'), ...E(404, 'NOT_FOUND'), ...E(409, 'ALREADY_REPLIED'), ...E(422, 'TEXT_BLOCKED'), ...E(429, 'RATE_LIMITED') } },
  { method: 'post', path: '/internal/users/:id/gifts/reply', tag: 'internal', summary: 'Decision 53: the same reply written in the chat ("Javob yozish"); the person comes from the signed path (bot, HMAC)', auth: 'hmac', params: { id: 'integer' }, body: GiftReplyInternalBody, status: 201, response: Responses.giftReplied,
    errors: { ...E(400, 'INVALID_ID', 'INVALID_BODY'), ...E(401, 'UNAUTHORIZED'), ...E(404, 'NOT_FOUND'), ...E(409, 'ALREADY_REPLIED'), ...E(422, 'TEXT_BLOCKED'), ...E(429, 'RATE_LIMITED') } },
  { method: 'get', path: '/internal/users/:id/marathon', tag: 'internal', summary: 'ARCHA.62 B7: today\'s standings of one daily marathon (kind guesses | invites) in the person\'s cohort: a page of 10 (10 pages) and the person\'s own place (HMAC)', auth: 'hmac', params: { id: 'integer' }, query: MarathonQuery, status: 200,
    response: z.object({ day: z.string(), kind: z.enum(['guesses', 'invites']), page: z.number().int(), pages: z.number().int(), total: z.number().int(), rows: z.array(z.object({ rank: z.number().int(), name: z.string(), score: z.number().int(), mine: z.boolean() })), me: z.object({ rank: z.number().int(), score: z.number().int() }).nullable() }),
    errors: { ...E(400, 'INVALID_ID', 'INVALID_QUERY'), ...E(401, 'UNAUTHORIZED'), ...E(404, 'NOT_FOUND') } },
  { method: 'post', path: '/internal/funnel', tag: 'internal', summary: 'One anonymised funnel event of the first-start flow (bot, HMAC; tracked=false when ANON_PEPPER is not set)', auth: 'hmac', body: FunnelBody, status: 200, response: Responses.tracked, errors: { ...E(400, 'INVALID_BODY'), ...E(401, 'UNAUTHORIZED') } },
  { method: 'get', path: '/v1/me/sessions', tag: 'profile', summary: 'Qurilmalar: my active sign-ins (newest first, at most 20) with the client platform (from the User-Agent of the sign-in); `current` marks this one', auth: 'session', status: 200, response: Responses.devices },
  { method: 'post', path: '/v1/me/sessions/revoke-others', tag: 'profile', summary: 'Qurilmalar: every other active sign-in of mine ends at once (its token stops working); a token from before the list answers 409 SESSION_NOT_TRACKED', auth: 'session', status: 200, response: Responses.sessionsRevoked, errors: E(409, 'SESSION_NOT_TRACKED') },
  { method: 'get', path: '/v1/santa/rooms', tag: 'santa', summary: 'Qorbobo: the rooms I am in (organiser or member), newest first, at most 50', auth: 'session', status: 200, response: Responses.santaRooms },
  { method: 'post', path: '/v1/santa/rooms', tag: 'santa', summary: 'Qorbobo: a new room by link (the caller is its organiser and first member); at most 5 open rooms a person, 20 creations an hour', auth: 'session', body: SantaCreateBody, status: 201, response: Responses.santaRoom, errors: { ...E(409, 'ROOM_LIMIT'), ...E(429, 'RATE_LIMITED') } },
  { method: 'post', path: '/v1/santa/rooms/join', tag: 'santa', summary: 'Qorbobo: join an open room with its invite code (10 characters); an unknown code is 404 like a missing room', auth: 'session', body: SantaJoinBody, status: 200, response: Responses.santaRoom, errors: { ...E(404, 'NOT_FOUND'), ...E(409, 'ROOM_CLOSED', 'ROOM_FULL', 'ALREADY_JOINED'), ...E(429, 'RATE_LIMITED') } },
  { method: 'get', path: '/v1/santa/rooms/:id', tag: 'santa', summary: 'Qorbobo: the room for a member only (others get 404). Before the reveal: members, my wish, the one I gift with their wish; the organiser also sees exclusions; after the reveal every pair', auth: 'session', params: { id: 'uuid' }, status: 200, response: Responses.santaRoom, errors: { ...idErr, ...E(404, 'NOT_FOUND') } },
  { method: 'post', path: '/v1/santa/rooms/:id/leave', tag: 'santa', summary: 'Qorbobo: a member leaves an open room (the organiser cannot); my wish and exclusions go with me', auth: 'session', params: { id: 'uuid' }, status: 200, response: Responses.ok, errors: { ...idErr, ...E(404, 'NOT_FOUND'), ...E(409, 'ORGANIZER_CANNOT_LEAVE', 'ROOM_LOCKED') } },
  { method: 'put', path: '/v1/santa/rooms/:id/wish', tag: 'santa', summary: 'Qorbobo: my wish, 1-300 characters, checked against the text blocklist; locked after the first draw', auth: 'session', params: { id: 'uuid' }, body: SantaWishBody, status: 200, response: Responses.santaWish, errors: { ...idErr, ...E(404, 'NOT_FOUND'), ...E(409, 'ROOM_LOCKED'), ...E(422, 'TEXT_BLOCKED') } },
  { method: 'put', path: '/v1/santa/rooms/:id/exclusions', tag: 'santa', summary: 'Qorbobo: the organiser replaces the exclusions (pairs of members who must not gift each other, either way round) before the draw', auth: 'session', params: { id: 'uuid' }, body: SantaExclusionsBody, status: 200, response: Responses.santaExclusions, errors: { ...idErr, ...E(403, 'NOT_ORGANIZER'), ...E(404, 'NOT_FOUND'), ...E(409, 'ROOM_LOCKED'), ...E(422, 'INVALID_PAIR') } },
  { method: 'post', path: '/v1/santa/rooms/:id/draw', tag: 'santa', summary: 'Qorbobo: the organiser draws (at least 3 members, every wish written, exclusions respected, nobody gifts self); again while drawn and before the reveal = a new round; each member is told privately', auth: 'session', params: { id: 'uuid' }, status: 200, response: Responses.santaDrawn, errors: { ...idErr, ...E(403, 'NOT_ORGANIZER'), ...E(404, 'NOT_FOUND'), ...E(409, 'NOT_ENOUGH_MEMBERS', 'WISHES_MISSING', 'DRAW_IMPOSSIBLE', 'ROOM_REVEALED') } },
  { method: 'post', path: '/internal/santa/group-rooms', tag: 'internal', summary: 'Qorbobo: the bot\'s /santa in a group: the group\'s open room (made once, a second /santa answers the same room) and the caller as its member (bot, HMAC)', auth: 'hmac', body: SantaGroupBody, status: 200, response: Responses.santaGroup, errors: { ...E(404, 'GROUP_UNKNOWN', 'NOT_FOUND') } },
  ...SOCIAL_OPS,
];

const clean = (s: unknown) => { const { $schema: _drop, ...rest } = s as Record<string, unknown>; return rest; };
const js = (t: z.ZodType, io: 'input' | 'output') => clean(z.toJSONSchema(t, { io, unrepresentable: 'any' }));
const ErrorEnvelope = { type: 'object', required: ['error'], properties: { error: { type: 'string' } } };

const SECURITY = { session: [{ bearer: [] }], staff: [{ bearer: [] }], hmac: [{ internalHmac: [] }], none: [] } as const;
const COMMON: Record<Auth, Record<number, string>> = {
  none: { 413: 'PAYLOAD_TOO_LARGE' },
  session: { 401: 'UNAUTHORIZED', 403: 'BANNED / CONSENT_REQUIRED / AGE_REQUIRED / AGE_RESTRICTED', 413: 'PAYLOAD_TOO_LARGE', 429: 'RATE_LIMITED' },
  staff: { 401: 'UNAUTHORIZED', 403: 'BANNED / FORBIDDEN', 413: 'PAYLOAD_TOO_LARGE', 429: 'RATE_LIMITED' },
  hmac: { 413: 'PAYLOAD_TOO_LARGE' },
};

/** Builds the OpenAPI 3.1 document. Deterministic: the same code gives the same bytes (drift test compares them). */
export function buildOpenApi(): Record<string, unknown> {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const op of OPS) {
    const path = op.path.replace(/:(\w+)/g, '{$1}');
    const parameters: unknown[] = Object.entries(op.params ?? {}).map(([name, t]) => ({
      name, in: 'path', required: true, schema: t === 'uuid' ? { type: 'string', format: 'uuid' } : t === 'string' ? { type: 'string' } : { type: 'integer' },
    }));
    if (op.query) {
      const q = js(op.query, 'input') as { properties?: Record<string, unknown>; required?: string[] };
      for (const [name, schema] of Object.entries(q.properties ?? {})) parameters.push({ name, in: 'query', required: q.required?.includes(name) ?? false, schema });
    }
    const errorStatuses: Record<string, unknown> = {};
    const merged: Record<number, string[]> = {};
    for (const [s, c] of Object.entries(COMMON[op.auth])) merged[Number(s)] = [c];
    for (const [s, codes] of Object.entries(op.errors ?? {})) merged[Number(s)] = [...new Set([...(merged[Number(s)] ?? []), ...codes])];
    for (const s of Object.keys(merged).map(Number).sort((a, b) => a - b)) {
      errorStatuses[String(s)] = { description: `error codes: ${merged[s]!.join(', ')}`, content: { 'application/json': { schema: ErrorEnvelope } } };
    }
    const success = op.response
      ? { description: 'OK', content: { 'application/json': { schema: js(op.response, 'output') } } }
      : { description: 'file', content: { 'application/json': { schema: { type: 'object' } } } };
    (paths[path] ??= {})[op.method] = {
      tags: [op.tag], summary: op.summary, operationId: `${op.method}${path.replace(/[^A-Za-z0-9]+(.)?/g, (_m, ch: string | undefined) => (ch ?? '').toUpperCase())}`,
      security: SECURITY[op.auth], ...(op.auth === 'staff' ? { 'x-staff-only': true } : {}),
      ...(parameters.length ? { parameters } : {}),
      ...(op.body ? { requestBody: { required: true, content: { 'application/json': { schema: js(op.body, 'input') } } } } : {}),
      responses: { [String(op.status)]: success, ...errorStatuses },
    };
  }
  return {
    openapi: '3.1.0',
    info: { title: 'Archajon API', version: '0.1.0', description: 'Generated from the zod schemas in services/api/src (see src/openapi.ts). Do not edit by hand: run `pnpm --filter @archajon/api openapi`.' },
    paths,
    components: {
      securitySchemes: {
        bearer: { type: 'http', scheme: 'bearer', description: 'Session token from POST /v1/auth' },
        internalHmac: { type: 'apiKey', in: 'header', name: 'x-internal-signature', description: 'hex HMAC-SHA256 of `${x-internal-timestamp}.${rawBody}`, timestamp within 30 s' },
      },
    },
  };
}
