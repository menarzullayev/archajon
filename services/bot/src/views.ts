// The small reply screens of the bot as plain functions of (language, a ctx-bound "open the Mini App" button). The handlers in bot.ts and the admin's
// /demo (decision 49) build them the same way, so the demo shows exactly what a person gets. Decision 55a: no screen here is without a button.
import { uzGenitive } from '@archajon/shared';
import { t, type Key, type Lang } from './i18n.js';
import type { Button } from './ports.js';

export interface View { text: string; buttons: Button[][] }
/** The Mini App button for the chat the update came from (web_app in a private chat, a link to the bot elsewhere). */
export type OpenFn = (text: string, param?: string) => Button;

/** Keys whose reply is only a text: the button is "open the Mini App" (decision 55a). */
export type InfoKey = 'unknown' | 'tempError' | 'paysupport' | 'feedbackOff' | 'supportSaved' | 'supportLimit' | 'supportCancelled' | 'ltCancelled' | 'paidThanks' | 'payDelayed' | 'errMaintenance' | 'errFeatureOff' | 'langSet' | 'ptsError' | 'ltExpired';
const SIMPLE: Record<'top' | 'karta' | 'video' | 'maktub', { btn: 'btnTop' | 'btnCard' | 'btnVideo' | 'btnLetters'; param: string }> = {
  top: { btn: 'btnTop', param: 'top' }, karta: { btn: 'btnCard', param: 'card' }, video: { btn: 'btnVideo', param: 'video' }, maktub: { btn: 'btnLetters', param: 'letters' },
};

/** Under /help in a private chat: "how it works" opens in place. */
export const helpHowButtons = (l: Lang): Button[][] => [[{ text: t(l, 'btnHow'), callbackData: 'how:help' }]];

export const views = {
  /** "Qanday ishlaydi": the five steps, the state button of the first message and "Orqaga" (`how:back` from /start, `how:helpback` from /help). */
  how: (l: Lang, howMain: Button, back: 'how:back' | 'how:helpback' = 'how:back'): View => ({ text: t(l, 'howText'), buttons: [[howMain], [{ text: t(l, 'btnBack'), callbackData: back }]] }),
  /** `/start tree_<id>`: a friend's tree, with the guess button. */
  treeLink: (l: Lang, open: OpenFn, name: string | null, treeId: string): View => ({ text: name ? t(l, 'startTreeNamed').replace('{name}', name) : t(l, 'startTree'), buttons: [[open(t(l, 'btnGuess'), `tree_${treeId}`)]] }),
  treeMissing: (l: Lang, open: OpenFn): View => ({ text: t(l, 'treeMissing'), buttons: [[open(t(l, 'btnOpen'))]] }),
  /** `/start sir_<chat>`: the group secrets. */
  sirOpen: (l: Lang, open: OpenFn, chatId: string | number): View => ({ text: t(l, 'sirOpen'), buttons: [[open(t(l, 'btnSir'), `g_${chatId}`)]] }),
  sirGroup: (l: Lang, botLink: string, chatId: string | number): View => ({ text: t(l, 'sirGroup'), buttons: [[{ text: t(l, 'btnSir'), url: `${botLink}?start=sir_${chatId}`, style: 'primary' }]] }),
  sirPrivate: (l: Lang, open: OpenFn): View => ({ text: t(l, 'sirPrivate'), buttons: [[open(t(l, 'btnOpen'))]] }),
  /** Qorbobo (Secret Santa). In a group: the room's join button (a link to the bot, which opens the Mini App with the code). */
  santaGroup: (l: Lang, botLink: string, code: string): View => ({ text: t(l, 'santaGroup'), buttons: [[{ text: t(l, 'btnSantaJoin'), url: `${botLink}?start=santa_${code}`, style: 'primary' }]] }),
  /** `/start santa_<code>` in private: the invitation and the Mini App button that joins the room. */
  santaJoin: (l: Lang, open: OpenFn, code: string): View => ({ text: t(l, 'santaJoin'), buttons: [[open(t(l, 'btnSantaJoin'), `santa_${code}`)]] }),
  /** idea 31: the guest's result, saved after the normal consent and age steps in the Mini App (the token travels in the start parameter) */
  /** the owner's name (a public one) makes the reply say whose tree the result goes on; without it the plain text */
  /** idea 13: the bot's search: the prompt (opens the Mini App search), the found tree, or the refusal texts */
  findAsk: (l: Lang, open: OpenFn): View => ({ text: t(l, 'botFindAsk'), buttons: [[open(t(l, 'btnFindOpen'), 'find')]] }),
  findFound: (l: Lang, open: OpenFn, title: string, n: number, treeId: string): View => ({ text: t(l, 'botFindFound').replace('{title}', title).replace('{n}', String(n)), buttons: [[open(t(l, 'btnOpen'), `tree_${treeId}`)]] }),
  findResult: (l: Lang, open: OpenFn, key: 'botFindNotFound' | 'botFindLimited'): View => ({ text: t(l, key), buttons: [[open(t(l, 'btnFindOpen'), 'find')]] }),
  guestSave: (l: Lang, open: OpenFn, token: string, ownerName?: string | null): View => ({
    text: ownerName ? t(l, 'guestIntroNamed').replace('{name}', l === 'uz' ? uzGenitive(ownerName) : ownerName) : t(l, 'guestIntro'),
    buttons: [[open(t(l, 'btnGuestSave'), `p_${token}`)]],
  }),
  /** /sovga in private: what Qorbobo is and how to start it (the Mini App button). */
  santaPrivate: (l: Lang, open: OpenFn): View => ({ text: t(l, 'santaPrivate'), buttons: [[open(t(l, 'btnSantaOpen'))]] }),
  /** /archa */
  archa: (l: Lang, open: OpenFn, hasTree: boolean): View => (hasTree
    ? { text: t(l, 'archa'), buttons: [[open(t(l, 'btnOpen'))], [{ text: t(l, 'btnShare'), switchInline: '' }]] }
    : { text: t(l, 'archaNone'), buttons: [[open(t(l, 'btnCreate'))]] }),
  /** /top, /karta, /video and /maktub (the last one in a group; in a private chat it is the letters box). */
  simple: (l: Lang, open: OpenFn, cmd: keyof typeof SIMPLE): View => ({ text: t(l, cmd), buttons: [[open(t(l, SIMPLE[cmd].btn), SIMPLE[cmd].param)]] }),
  /** /qorbobo (and the "Guruh" menu button): in a private chat it explains and offers the group picker. */
  qorbobo: (l: Lang, botLink: string, inPrivate: boolean): View => (inPrivate
    ? { text: t(l, 'qorboboPrivate'), buttons: [[{ text: t(l, 'btnPickGroup'), url: `${botLink}?startgroup=qorbobo` }]] }
    : { text: t(l, 'qorbobo'), buttons: [[{ text: t(l, 'btnQorbobo'), url: `${botLink}?start=qorbobo`, style: 'success' }]] }),
  /** /help: in a private chat the first button opens "how it works" in place. */
  help: (l: Lang, open: OpenFn, inPrivate: boolean): View => ({ text: t(l, 'help'), buttons: inPrivate ? helpHowButtons(l) : [[open(t(l, 'btnOpen'))]] }),
  /** The first message in a group: the pitch and the Mini App link. */
  groupPitch: (l: Lang, open: OpenFn): View => ({ text: t(l, 'startPitch'), buttons: [[open(t(l, 'btnMakeTree'))]] }),
  privacy: (l: Lang, baseUrl: string, app: (param?: string) => string, inPrivate: boolean): View => {
    const url = `${baseUrl}/privacy/${l}`;   // the policy in the person's language (served by the API)
    const rows: Button[][] = [[{ text: t(l, 'btnPrivacy'), url }]];
    if (inPrivate) rows.push([{ text: t(l, 'btnExport'), webApp: app('export') }], [{ text: t(l, 'btnDelete'), webApp: app('delete') }]);
    return { text: `${t(l, 'privacy')} ${url}`, buttons: rows };
  },
  stop: (l: Lang): View => ({ text: t(l, 'stopDone'), buttons: [[{ text: t(l, 'btnResume'), callbackData: 'notif:on' }]] }),
  banned: (l: Lang, open: OpenFn): View => ({ text: t(l, 'bannedShort'), buttons: [[open(t(l, 'btnAppeal'), 'appeal')]] }),
  /** The support / feedback intake is waiting for the person's message: the button leaves it. */
  intake: (l: Lang, key: 'supportAsk' | 'feedbackAsk'): View => ({ text: t(l, key), buttons: [[{ text: t(l, 'btnLtCancel'), callbackData: 'sup:x' }]] }),
  /** A short text and the way on: "open the Mini App". */
  info: (l: Lang, open: OpenFn, key: InfoKey | Key): View => ({ text: t(l, key), buttons: [[open(t(l, 'btnOpen'))]] }),
  /** idea 51: the owner's yes or no, asked in the group; only the owner's press counts (the callback carries the owner id). */
  elonAsk: (l: Lang, treeId: string, gen: number, askedAt: number): View => ({ text: t(l, 'elonAsk'), buttons: [[{ text: t(l, 'elonYes'), callbackData: `elon:y:${treeId}:${gen}:${askedAt.toString(36)}`, style: 'success' }, { text: t(l, 'elonNo'), callbackData: `elon:n:${treeId}:${gen}:${askedAt.toString(36)}` }]] }),
  /** the announcement: the owner's first name when shown publicly, else the anonymous line */
  elonPost: (l: Lang, open: OpenFn, name: string | null | undefined): View => ({ text: name ? t(l, 'elonPost').replace('{name}', name) : t(l, 'elonPostAnon'), buttons: [[open(t(l, 'btnOpen'))]] }),
  /** A payment was taken: "Archani ochish" under the thanks. */
  /** decision 55b: what an old message becomes when its button can no longer be served */
  stale: (l: Lang, open: OpenFn): View => ({ text: t(l, 'uiStaleButton'), buttons: [[open(t(l, 'btnOpen'))]] }),
  paid: (l: Lang, open: OpenFn, key: 'paidThanks' | 'payDelayed'): View => ({ text: t(l, key), buttons: [[open(t(l, 'btnOpenMyTree'))]] }),
};
