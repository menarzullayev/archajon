import { isGreetingLook } from '@archajon/shared';
import type { LookPictures } from './look-pictures.js';
import type { Sql } from 'postgres';
import { anonUi, compatUi, links } from '@archajon/shared';
import { pickLang, t, type Key, type Lang } from './i18n.js';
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

const ORDER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Every kind `render` knows (decision 49: the admin's /demo shows each; a test keeps this list and the switch below in step). */
export const NOTIFICATION_KINDS: readonly string[] = [
  'moderation_action', 'moderation_appeal', 'export_ready', 'refund_rejected', 'payment_refunded', 'export_failed', 'gift_received', 'gift_reply', 'guess_received', 'guess_digest', 'your_turn', 'result_picture', 'portrait_ready', 'broadcast', 'admin_alert',
  'letter_received', 'letters_opened', 'link_letter_claimed', 'link_letter_opened', 'job_done', 'archa_reminder', 'gift_claimed', 'gift_refunded', 'santa_drawn', 'santa_revealed', 'compat_joined', 'compat_done', 'secret_revealed',
];

/** Text and buttons for one notification: in `lang` (the person's language in the bot, ARCHA.56) when given, else the language stored with it. Unknown kinds render nothing and are dropped. */
export function render(n: QueuedNotification, baseUrl: string, lang?: Lang | null): { text: string; buttons?: Button[][] } | null {
  const r = renderKind(n, baseUrl, lang);
  // idea 43: with several trees the push says which tree it is about (core.notification_claim adds treeTopic only then, migration 0110)
  const key = TOPIC_KINDS.has(n.kind) ? TREE_TOPIC_KEYS.get(String(n.payload['treeTopic'] ?? '')) : undefined;
  if (!r || !key) return r;
  const l: Lang = lang ?? pickLang(String(n.payload['lang'] ?? 'uz'));
  return { ...r, text: `${r.text}\n${t(l, 'botTreeTopic').replace('{topic}', t(l, key))}` };
}

/** Pushes about one of the person's own trees (their payload carries its treeId). */
const TOPIC_KINDS = new Set(['guess_received', 'gift_received', 'letter_received']);
const TREE_TOPIC_KEYS = new Map<string, Key>(Object.entries({
  friends: 'uiTopicFriends', sweetheart: 'uiTopicSweetheart', family: 'uiTopicFamily', colleagues: 'uiTopicColleagues', classmates: 'uiTopicClassmates', sport: 'uiTopicSport',
  followers: 'uiTopicFollowers', students: 'uiTopicStudents', neighbours: 'uiTopicNeighbours', playful: 'uiTopicPlayful', quick: 'uiTopicQuick', mixed: 'uiTopicMixed', own: 'uiTopicOwn',
} satisfies Record<string, Key>));

function renderKind(n: QueuedNotification, baseUrl: string, lang?: Lang | null): { text: string; buttons?: Button[][] } | null {
  const l: Lang = lang ?? pickLang(String(n.payload['lang'] ?? 'uz'));
  const open = (text: string, param?: string): Button[][] => [[{ text, webApp: links.miniApp(baseUrl) + (param ? `?startapp=${param}` : ''), style: 'primary' }]];
  const p = n.payload;
  switch (n.kind) {
    // decision 55a: no push without a button: where there is nothing special to open, "Archani ochish"
    case 'moderation_action': {
      const relief = p['kind'] === 'unban' || p['kind'] === 'restore';
      return relief ? { text: t(l, 'nModRelief'), buttons: open(t(l, 'btnOpen')) } : { text: t(l, 'nModRestrict'), buttons: open(t(l, 'btnDecision'), `decision_${Number(p['actionId'])}`) };
    }
    case 'moderation_appeal': return { text: t(l, p['accepted'] === true ? 'nAppealAccepted' : 'nAppealRejected'), buttons: open(t(l, 'btnOpen')) };
    case 'export_ready': return { text: t(l, 'nExportReady'), buttons: open(t(l, 'btnYourData'), 'export') };
    case 'refund_rejected': return { text: t(l, 'nRefundRejected'), buttons: open(t(l, 'btnOpen')) };
    case 'payment_refunded': return { text: t(l, 'nPaymentRefunded'), buttons: open(t(l, 'btnOpen')) };
    // decision 102 B: the sender of a gift link is told it was taken (never by whom) or that it came back unclaimed
    case 'gift_claimed': return { text: t(l, 'nGiftClaimed'), buttons: open(t(l, 'btnOpen')) };
    case 'gift_refunded': return { text: t(l, 'nGiftRefunded').replace('{n}', `${Math.max(0, Math.trunc(Number(p['amount']) || 0))} ${t(l, 'ptsUnit')}`), buttons: open(t(l, 'btnOpen')) };
    case 'export_failed': return { text: t(l, 'nExportFailed'), buttons: open(t(l, 'btnYourData'), 'export') };
    // Moslik testi (B2): the inviter learns the partner joined; both learn the score. The link opens the test in the Mini App.
    case 'compat_joined': return { text: compatUi(l).joined, buttons: open(compatUi(l).btnOpen, `moslik_${String(p['id'])}`) };
    // Kim bu? (B2): the round is over; the person who guessed right learns who wrote it (the name is the author's first name)
    case 'secret_revealed': return { text: anonUi(l).notice.replace('{name}', String(p['name'] ?? '')), buttons: open(t(l, 'btnOpen'), `g_${String(p['chatId'])}`) };
    case 'compat_done': return { text: compatUi(l).done.replace('{score}', String(Number(p['score']))), buttons: open(compatUi(l).btnOpen, `moslik_${String(p['id'])}`) };
    case 'gift_received': {   // decision 53: the order id lets the receiver answer from the chat; an older push has none (no such button). The sender is never part of it.
      const order = typeof p['orderId'] === 'string' && ORDER_ID.test(p['orderId']) ? p['orderId'] : null;
      return { text: t(l, 'nGiftReceived'), buttons: [...open(t(l, 'btnOpen')), ...(order ? [[{ text: t(l, 'btnGiftReply'), callbackData: `gr:${order}` }]] : [])] };
    }
    case 'gift_reply': return { text: t(l, 'nGiftReply').replace('{text}', [...String(p['body'] ?? '')].slice(0, 200).join('')), buttons: open(t(l, 'btnOpen')) };   // decision 53: the receiver's answer, shown to the sender
    // B3: the score out of the tree's questions (10, 8 on a quick tree; an older push has no total: 10) and the balls on the tree; no name (the answerer stays anonymous). An older push has no count.
    case 'guess_received': {
      const total = Math.max(1, Math.min(10, Math.trunc(Number(p['total'])) || 10));
      const score = Math.max(0, Math.min(total, Math.trunc(Number(p['score'])) || 0));
      const count = Math.trunc(Number(p['count']));
      const text = Number.isFinite(count) && count > 0
        ? t(l, 'nGuessReceived').replace('{score}', String(score)).replace('{total}', String(total)).replace('{n}', String(count))
        : t(l, 'nGuessReceivedShort').replace('{score}', String(score)).replace('{total}', String(total));
      // idea 47: one tap turns a stream of these into one digest every 3 hours
      return { text, buttons: [...open(t(l, 'btnOpen')), [{ text: t(l, 'botToDigest'), callbackData: 'gm:digest' }]] };
    }
    // idea 47: the answers of a period in one push (anonymous: only how many); one tap brings back a push per answer
    case 'guess_digest': {
      const n = Math.max(1, Math.trunc(Number(p['count'])) || 1);
      return { text: t(l, 'botDigest').replace('{n}', String(n)), buttons: [...open(t(l, 'btnOpen')), [{ text: t(l, 'botToEach'), callbackData: 'gm:each' }]] };
    }
    // ARCHA.28: the friend (a named answerer) made their first tree; the button opens that tree to be answered. Only named answers reach here.
    case 'your_turn': {
      const tree = typeof p['treeId'] === 'string' && ORDER_ID.test(p['treeId']) ? p['treeId'] : null;
      const name = String(p['name'] ?? '').slice(0, 32);
      return { text: t(l, 'nYourTurn').replace('{name}', name), buttons: open(t(l, 'btnYourTurn'), tree ? `tree_${tree}` : undefined) };
    }
    case 'portrait_ready': return { text: t(l, 'nPortraitReady'), buttons: open(t(l, 'btnPortrait'), 'portrait') };   // idea 20
    case 'result_picture': return { text: t(l, 'nResultPicture'), buttons: open(t(l, 'btnOpen')) };   // the photo itself is sent by createNotifier's picture path
    case 'broadcast': return { text: String(p['text'] ?? '').slice(0, 3500), buttons: open(t(l, 'btnOpen')) };   // the owner's message, queued like any other notification
    case 'admin_alert': if (p['code'] === 'error_digest') return { text: String(p['text'] ?? '').slice(0, 3500), buttons: open(t(l, 'btnOpen')) };   // decision 47: the API's grouped error summary (counts and places only, built by @archajon/shared/error-digest); 55a: with a button
      return { text: p['code'] === 'limit_hit' ? t(l, 'nAdminLimit').replace('{action}', String(p['action'] ?? '')).replace('{actor}', String(p['actor'] ?? '')).replace('{limit}', String(p['limit'] ?? '')) : String(p['code'] ?? ''), buttons: open(t(l, 'btnOpen')) };
    case 'letter_received': {   // ARCHA.63 M3: one push per letter; the body and the author never travel in it, only the first letter of the hint
      const hint = typeof p['hint'] === 'string' ? [...p['hint']].slice(0, 1).join('') : '';
      return { text: hint ? t(l, 'nLetterReceived').replace('{hint}', hint) : t(l, 'nLetterReceivedHidden'), buttons: [[{ text: t(l, 'btnLtInbox'), callbackData: 'lt:in:0', style: 'primary' }]] };
    }
    case 'letters_opened': return { text: t(l, 'nLettersOpened').replace('{n}', String(Math.max(0, Math.trunc(Number(p['count']) || 0)))), buttons: open(t(l, 'btnOpenWishes'), 'letters') };
    case 'link_letter_claimed': return { text: t(l, 'nLkClaimed'), buttons: [[{ text: t(l, 'btnLkMine'), callbackData: 'lk:l:0', style: 'primary' }]] };
    case 'link_letter_opened': return { text: t(l, p['role'] === 'author' ? 'nLkOpenedAuthor' : 'nLkOpened'), buttons: [[{ text: t(l, 'btnLkMine'), callbackData: 'lk:l:0', style: 'primary' }]] };
    // decision 100: one short reminder a day while the archa is not finished; a draft opens the Mini App (resume CTA), a tree opens its page (share)
    case 'archa_reminder': {
      const tree = typeof p['treeId'] === 'string' && ORDER_ID.test(p['treeId']) ? p['treeId'] : null;
      if (p['draft'] === true || !tree) return { text: t(l, 'nRemindDraft'), buttons: open(t(l, 'btnRemindDraft')) };
      return { text: t(l, 'nRemindTree'), buttons: open(t(l, 'btnRemindTree'), `tree_${tree}`) };
    }
    // Qorbobo: the draw is private (only the giver sees the one they gift); the reveal tells everyone that the pairs are open. The button opens the room.
    case 'santa_drawn': case 'santa_revealed': {
      const room = typeof p['roomId'] === 'string' && ORDER_ID.test(p['roomId']) ? p['roomId'] : null;
      return { text: t(l, n.kind === 'santa_drawn' ? 'nSantaDrawn' : 'nSantaRevealed'), buttons: open(t(l, 'btnSantaOpen'), room ? `santa_${room}` : undefined) };
    }
    case 'job_done': return { text: t(l, p['ok'] === false ? 'nJobFailed' : 'nJobDone'), buttons: open(t(l, 'btnOpen')) };
    default: return null;
  }
}

/** Kinds that are NOT transactional (core.enqueue_notification): /stop silences them. Moderation, export and payment messages always arrive. */
export const VALUE_KINDS: readonly string[] = ['guess_received', 'guess_digest', 'gift_received', 'gift_reply', 'job_done', 'broadcast', 'letter_received', 'link_letter_claimed', 'gift_claimed'];
/** W2: the wishes-opened push is queued as transactional (quiet hours and the daily limit do not apply, ARCHA.42) but /stop still silences it: checked at send time too. */
export const STOP_KINDS: readonly string[] = [...VALUE_KINDS, 'letters_opened', 'link_letter_opened', 'archa_reminder'];
/** Sent without sound (ARCHA.42) and paced: about 25 messages a second with a little jitter (Telegram allows ~30/s to different chats). */
export const SILENT_KINDS: readonly string[] = ['letters_opened', 'link_letter_opened'];
const PACE_MS = 40;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function createNotifier(o: { looks?: LookPictures; store: NotificationsPort; tg: TelegramPort; baseUrl: string; log?: (m: string) => void; batch?: number; /** wait between two silent sends (default 40 ms + 0-10 ms jitter) */ pace?: () => Promise<void>; /** true when the person pressed /stop (checked at send time, so a /stop after queueing still counts) */ isOff?: (userId: number) => Promise<boolean>; /** ARCHA.56: the language the person chose in the bot (null: never chose); a failing lookup falls back to the payload's language */ langOf?: (userId: number) => Promise<Lang | null>; /** idea 2+3: the owner's picture: the PNG of a finished result_picture job (fetched by the job id) and its photo send */ picture?: { fetch: (userId: number, jobId: string) => Promise<Uint8Array>; send: (chatId: number, bytes: Uint8Array, caption: string, shareLabel: string) => Promise<void> } }) {
  const log = o.log ?? (() => {});
  /** Sends everything that is due; returns how many were sent. A user who blocked the bot is marked, not retried. */
  async function drain(): Promise<number> {
    let sent = 0;
    const size = o.batch ?? 20;
    // keep claiming while full batches come back (a burst of wish pushes is thousands of rows); the cap keeps one pass finite
    for (let pass = 0; pass < 200; pass++) {
      const batch = await o.store.claim(size);
      for (const n of batch) {
        try {
          const lang = o.langOf ? await o.langOf(n.userId).catch(() => null) : null;
          if (n.kind === 'result_picture') {   // idea 2+3: a photo, not a text; the PNG is fetched by job id (the owner's own job)
            const lp = pickLang(lang ?? String(n.payload['lang'] ?? 'uz'));
            if (!o.picture || typeof n.payload['jobId'] !== 'string') { await o.store.finish(n.id, 'failed', 'picture not configured'); continue; }
            const bytes = await o.picture.fetch(n.userId, n.payload['jobId']);
            await o.picture.send(n.userId, bytes, t(lp, 'nResultPicture'), t(lp, 'btnResultShare'));
            await o.store.finish(n.id, 'sent');
            sent++;
            continue;
          }
          const r = render(n, o.baseUrl, lang);
          if (!r) { await o.store.finish(n.id, 'failed', `unknown kind ${n.kind}`); continue; }
          if (o.isOff && STOP_KINDS.includes(n.kind) && await o.isOff(n.userId)) { await o.store.finish(n.id, 'cancelled', 'user pressed /stop'); continue; }
          const silent = SILENT_KINDS.includes(n.kind);
          // a greeting that opens at New Year: its look picture first (ARCHA.64), then the push text
          if (n.kind === 'link_letter_opened' && n.payload['role'] === 'recipient' && o.looks && isGreetingLook(n.payload['look'])) await o.looks.send(n.userId, n.payload['look'], '').catch(() => {});
          await o.tg.sendMessage(n.userId, r.text, r.buttons, silent ? { silent: true } : undefined);
          await o.store.finish(n.id, 'sent');
          sent++;
          // a friend answered, so the tree exists: the menu button turns from "Make a tree" into "My tree" (cosmetic, failures ignored)
          if (n.kind === 'guess_received') void o.tg.setMenuButton(n.userId, t(lang ?? pickLang(String(n.payload['lang'] ?? 'uz')), 'menuButton'), links.miniApp(o.baseUrl)).catch(() => {});
          if (silent) await (o.pace ?? (() => sleep(PACE_MS + Math.random() * 10)))();
        } catch (e) {
          if (e instanceof BlockedError) { await o.store.finish(n.id, 'blocked', 'bot blocked by the user').catch(() => {}); continue; }   // 403: chat gone or bot blocked, never retried
          // class name only: messages from fetch/grammY can embed the bot token URL
          log(`notification ${n.id} not sent (${e instanceof Error ? e.name : 'error'})`);
          await o.store.finish(n.id, 'failed', e instanceof Error ? e.name : 'error').catch(() => {});
        }
      }
      if (batch.length < size) break;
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
