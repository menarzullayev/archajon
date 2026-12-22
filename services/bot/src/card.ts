import { randomUUID } from 'node:crypto';
import type { Bot, Context } from 'grammy';
import {
  ACTION_PACKS, DEFAULT_ZONE, CARD_AI_FREE_PER_DAY, CARD_DESIGNS, CARD_KINDS, CARD_START_LINK, CARD_STYLES, CARD_WISHES, PORTRAIT_STYLES, POINT_COSTS, cardName, cardOwnWish, cardSignName, cardStepText, ct, ct64, nextWish, CARD_DESIGN_STARS,
  type CardDesign, type CardKind, type CardStyle, type Lang, type PortraitStyle,
} from '@archajon/shared';
import type { CardDeps, CardDraft, CardState } from './card-ports.js';
import { t as tr } from './i18n.js';
import type { Button } from './ports.js';

/** ARCHA.61: the greeting card made inside the bot chat: name -> who -> design -> lettering -> picture; then another wish, an AI wish, a new name, another design, an animation, sending it on. */

const TIMEOUTS = { image: 90_000, video: 180_000, wish: 60_000, portrait: 240_000 };
const NO_STATE: CardState = { pro: false, designs: [], videoFree: false };
const TASHKENT = new Intl.DateTimeFormat('en-CA', { timeZone: DEFAULT_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
/** The calendar day of the "3 free AI wishes a day" counter. */
export const cardDay = (now: Date): string => TASHKENT.format(now);
/** A fresh idempotency key for one job (the API and the ledger charge once per key). */
const newKey = (): string => randomUUID().replace(/-/g, '');

export interface CardEnv {
  deps: CardDeps;
  langOf(ctx: Context): Lang;
  /** the bot's own answer to a button press (always sent exactly once per press) */
  answer(callbackId: string, text?: string): Promise<void>;
  botLink: string;
  /** the Mini App wallet, for a person with too few points */
  walletButton(l: Lang): Button;
  /** "Ochish": the Mini App button every note of the flow carries (decision 55a: no bot message without a button) */
  openButton(l: Lang): Button;
  /** the support intake is closed when the card flow starts, so the next text is a name and not a support message */
  cancelSupport?(userId: number): Promise<unknown>;
  /** decision 80: rewrites the message a button was pressed on (the /start message when the flow starts from its button); false = it cannot be edited */
  editHere?(ctx: Context, text: string, buttons: Button[][]): Promise<boolean>;
  /** decision 80: the cancel of a flow that started on the /start message puts that /start view back */
  backToStart?(ctx: Context): Promise<void>;
  now(): Date;
  rand(): number;
  sleep(ms: number): Promise<unknown>;
}

/** Telegram's "message gone / cannot be changed" is not an error of ours: the flow then sends a new message. */
const quiet = async <T>(p: Promise<T>): Promise<T | null> => p.catch((e) => { if (e instanceof Error && e.name === 'BlockedError') throw e; return null; });

/** decision 82: the card's caption is a text link to the start link (none when the Pro mark is off) */
const linkOf = (markOff: boolean, text: string): { text: string; url: string } | undefined => (markOff ? undefined : { text, url: CARD_START_LINK });

export function cardPaidNotice(l: Lang, design: string): { text: string; buttons: Button[][] } | null {
  const c = ct(l);
  if (design === 'all') return { text: ct64(l).unlockedAll, buttons: [[{ text: c.btnContinue, callbackData: 'c:cont', style: 'primary' }]] };   // ARCHA.64: one purchase opens every premium design
  if (!CARD_DESIGNS.some((d) => d.id === design)) return null;
  return { text: c.unlocked.replace('{design}', c.designs[design as CardDesign]), buttons: [[{ text: c.btnContinue, callbackData: 'c:cont', style: 'primary' }]] };
}

/** The card flow's keyboards as plain functions: the chat flow below and the admin's /demo (decision 49) build them the same way. */
export function cardKeyboards(aiWish: boolean) {
  const cancelBtn = (l: Lang, data = 'c:x'): Button[] => [{ text: ct(l).btnCancel, callbackData: data }];
  const kindsKb = (l: Lang): Button[][] => {
    const b = CARD_KINDS.map((k): Button => ({ text: ct(l).kinds[k], callbackData: `c:k:${k}` }));
    return [b.slice(0, 2), b.slice(2, 4), b.slice(4, 6), b.slice(6), cancelBtn(l)];
  };
  const designsKb = (l: Lang, owned: readonly string[], cancel: string): Button[][] => {
    const c = ct(l);
    // decision 82: numbered like the preview picture; a locked premium design shows its Stars price
    const b = CARD_DESIGNS.map((d, i): Button => ({ text: `${i + 1}. ${!d.premium ? c.designs[d.id] : owned.includes(d.id) ? `✨ ${c.designs[d.id]}` : `🔒 ${c.designs[d.id]} ⭐ ${CARD_DESIGN_STARS}`}`, callbackData: `c:d:${d.id}` }));
    const rows: Button[][] = [];
    for (let i = 0; i < b.length; i += 2) rows.push(b.slice(i, i + 2));
    return [...rows, cancelBtn(l, cancel)];
  };
  const stylesKb = (l: Lang, cancel = 'c:x'): Button[][] => [CARD_STYLES.map((s): Button => ({ text: ct(l).styles[s], callbackData: `c:s:${s}` })), cancelBtn(l, cancel)];
  /** B8: the finished card: one big "📨 Yuborish", "✏️ Tahrirlash" (the wishes, design, font and animation live there), and the start link as a URL button (none when the Pro mark is off) */
  const resultKb = (l: Lang, markOff = false): Button[][] => {
    const c = ct(l);
    return [
      [{ text: c.btnShare, switchInline: 'card', style: 'primary' }],
      [{ text: ct64(l).btnEditMenu, callbackData: 'c:tm' }],
      ...(markOff ? [] : [[{ text: ct64(l).btnMakeOwn, url: CARD_START_LINK }]]),
    ];
  };
  /** decision 82 / B8: "✏️ Tahrirlash" turns the keyboard into the edit actions (wishes, design, font, animation); "← Orqaga" brings the card's keyboard back */
  const resultEditKb = (l: Lang, st: CardState, markOff: boolean): Button[][] => {
    const c = ct(l);
    const rows: Button[][] = [
      [{ text: c.btnOtherWish, callbackData: 'c:other' }, ...(aiWish ? [{ text: c.btnAiWish, callbackData: 'c:ai' }] : [])],
      [{ text: ct64(l).btnOwnWish, callbackData: 'c:ow' }, { text: c.btnDesign, callbackData: 'c:design' }],
      [{ text: ct64(l).btnFont, callbackData: 'c:font' }, { text: c.btnAnimate, callbackData: 'c:anim' }],
      [{ text: ct64(l).btnEdit, callbackData: 'c:edit' }],
    ];
    if (st.pro) rows.push([{ text: markOff ? c.markOff : c.markOn, callbackData: 'c:mark' }]);   // only Pro may switch the mark off
    rows.push([{ text: tr(l, 'btnBack'), callbackData: 'c:tb' }]);
    return rows;
  };
  /** The first question (the name): the portrait entry (only when the image model has a key) and "Bekor qilish". */
  const nameKb = (l: Lang, portrait: boolean): Button[][] => (portrait ? [[{ text: ct64(l).btnPortrait, callbackData: 'c:pt' }], cancelBtn(l)] : [cancelBtn(l)]);
  return { cancelBtn, nameKb, kindsKb, designsKb, stylesKb, resultKb, resultEditKb };
}

export function registerCard(bot: Bot, env: CardEnv): { begin(ctx: Context): Promise<void> } {
  const { deps } = env;
  const { api, tg, store } = deps;
  const to = { ...TIMEOUTS, ...deps.timeouts };
  const poll = deps.pollMs ?? 800;
  const busy = new Set<number>();
  const { cancelBtn, nameKb, kindsKb, designsKb, stylesKb, resultKb, resultEditKb } = cardKeyboards(!!deps.aiWish);

  /** decision 55a: a note, a progress line or a refusal of the flow still carries one button (the Mini App) */
  const noteKb = (l: Lang): Button[][] => [[env.openButton(l)]];
  /** decision 55b: a press that cannot be served (the draft is gone, the step has moved on): the old message becomes one short line + "Ochish"; a photo cannot be rewritten, then only the toast says it */
  async function staleButton(ctx: Context, l: Lang): Promise<void> {
    const cb = ctx.callbackQuery!;
    const edited = cb.message ? await quiet(tg.editText(cb.message.chat.id, cb.message.message_id, tr(l, 'uiStaleButton'), noteKb(l))) : null;
    await env.answer(cb.id, edited ? undefined : ct(l).stale);
  }

  const complete = (d: CardDraft): d is CardDraft & Required<Pick<CardDraft, 'name' | 'kind' | 'design' | 'style'>> => !!(d.name && d.kind && d.design && d.style);
  const stateOf = (uid: number): Promise<CardState> => api.state(uid).catch(() => NO_STATE);

  /** Shows `text` on the flow's message (edited in place), or on a new one when that message is gone. */
  async function show(chatId: number, d: CardDraft, field: 'msgId' | 'promptId', text: string, buttons: Button[][]): Promise<void> {
    const id = d[field];
    if (id !== undefined && (await quiet(tg.editText(chatId, id, text, buttons)))) return;
    d[field] = await tg.sendText(chatId, text, buttons);
  }
  /** The message a choice screen (design list, unlock offer) lives on: the side message of a finished card, the flow's own message while it is being made. */
  const surface = (d: CardDraft): 'msgId' | 'promptId' => (d.promptId !== undefined ? 'promptId' : 'msgId');

  async function begin(ctx: Context, fromStart = false): Promise<void> {
    const uid = ctx.from!.id; const chatId = ctx.chat!.id; const l = env.langOf(ctx);
    if (ctx.chat!.type !== 'private') {
      await tg.sendText(chatId, ct(l).privateOnly, [[{ text: ct(l).menuCard, url: `${env.botLink}?start=card` }]]);
      return;
    }
    await env.cancelSupport?.(uid).catch(() => {});
    const old = await store.get(uid);
    if (old?.promptId !== undefined) await quiet(tg.deleteMessage(chatId, old.promptId));
    const d: CardDraft = { step: 'name', wishIdx: 0, sign: cardSignName(ctx.from!.first_name) };   // K1: the sign-off is the sender's Telegram name until they change it
    const first = cardStepText(l, 1, ct(l).askFirst);
    const kb = nameKb(l, !!deps.portrait);   // K7: the portrait entry is on the first screen, only when the image model has a key
    // decision 80: from the /start menu's button the /start message itself becomes step 1; too old to edit: a new message
    const startMsg = ctx.callbackQuery?.message;
    if (fromStart && startMsg && env.editHere && (await env.editHere(ctx, first, kb))) { d.msgId = startMsg.message_id; d.startMsg = true; }
    else d.msgId = await tg.sendText(chatId, first, kb);
    await store.set(uid, d);
  }

  /** "Hurmat bilan, Ali": the sign-off line of the card in the person's language; null when there is none. */
  const signLine = (d: CardDraft, l: Lang): string | null => (d.sign ? ct64(l).signLine.replace('{name}', d.sign) : null);

  async function lookFor(d: CardDraft, l: Lang): Promise<string> {
    const list = CARD_WISHES[l][d.kind!];
    if (d.wishIdx >= 0) d.wish = list[d.wishIdx % list.length]!;
    return d.wish!;
  }

  type Wait = { state: 'done' | 'failed' | 'rejected'; text: string | null } | null;
  async function wait(uid: number, jobId: string, timeoutMs: number, o: { key?: string; lang?: string } = {}): Promise<Wait> {
    const end = Date.now() + timeoutMs;
    for (;;) {
      const s = await api.job(uid, jobId, o).catch(() => null);   // a lost answer is asked again until the time is up
      if (s && (s.state === 'done' || s.state === 'failed' || s.state === 'rejected')) return { state: s.state, text: s.text };
      if (Date.now() >= end) return null;
      await env.sleep(poll);
    }
  }

  /** Draws the card and puts it on the flow's message (a new picture message the first time, an in-place edit afterwards). false: it could not be drawn (the person is told). */
  async function render(uid: number, chatId: number, l: Lang, d: CardDraft, onBlocked?: () => Promise<void>): Promise<boolean> {
    const c = ct(l);
    if (!complete(d)) return false;
    const wish = await lookFor(d, l);
    const st = await stateOf(uid);
    const markOff = st.pro && await store.markOff(uid).catch(() => false);
    const first = d.step !== 'ready';
    if (first) await show(chatId, d, 'msgId', c.rendering, noteKb(l));
    const fail = async () => {
      if (first) await show(chatId, d, 'msgId', c.renderFail, [[{ text: c.btnRetry, callbackData: 'c:go', style: 'primary' }], cancelBtn(l)]);
      else await tg.sendText(chatId, c.renderFail, [[{ text: c.btnRetry, callbackData: 'c:go' }]]);
      await store.set(uid, d);
      return false;
    };
    const started = await api.startJob(uid, { kind: 'card_image', params: { name: d.name, recipientKind: d.kind, language: l, design: d.design, style: d.style, wish, mark: !markOff, signature: signLine(d, l) }, key: newKey() }).catch(() => null);
    if (started && !started.ok && started.error === 'TEXT_BLOCKED' && onBlocked) { await onBlocked(); return false; }
    if (!started?.ok) return fail();
    const done = await wait(uid, started.jobId, to.image);
    if (done?.state !== 'done') return fail();
    const bytes = await api.file(uid, started.jobId).catch(() => null);
    if (!bytes) return fail();
    const kb = resultKb(l, markOff);
    let placed: { fileId: string } | null = null;
    if (!first && d.msgId !== undefined) placed = await quiet(tg.editPhoto(chatId, d.msgId, bytes, undefined, kb));
    if (placed) {
      if (placed.fileId) d.fileId = placed.fileId;
    } else {
      const sent = await tg.sendPhoto(chatId, bytes, undefined, kb);
      if (d.msgId !== undefined) await quiet(tg.deleteMessage(chatId, d.msgId));   // the wizard's text (or the photo that could not be edited)
      d.msgId = sent.messageId; d.fileId = sent.fileId;
    }
    if (d.promptId !== undefined) { await quiet(tg.deleteMessage(chatId, d.promptId)); delete d.promptId; }
    if (!markOff) d.caption = `${c.caption}\n${CARD_START_LINK}`; else delete d.caption;   // the inline share has no link entity: it carries the URL (the card message itself has the URL button)
    d.step = 'ready';
    await store.set(uid, d);
    return true;
  }

  /** Runs `fn` for one person at a time: a second press while the first is still drawing is told to wait. */
  async function exclusive(ctx: Context, fn: () => Promise<void>, answered = true): Promise<void> {
    const uid = ctx.from!.id;
    if (busy.has(uid)) { if (!answered) await env.answer(ctx.callbackQuery!.id, ct(env.langOf(ctx)).rendering); return; }
    busy.add(uid);
    try { await fn(); } finally { busy.delete(uid); }
  }

  /** The full animation: the API charges it (the first free, Pro free, else 2 points); the file is sent when the worker is done. */
  async function fullVideo(ctx: Context, uid: number, chatId: number, l: Lang, d: CardDraft, st: CardState): Promise<void> {
    const c = ct(l);
    const cbId = ctx.callbackQuery!.id;
    const wish = await lookFor(d, l);
    const markOff = st.pro && await store.markOff(uid).catch(() => false);
    const key = newKey();
    const started = await api.startJob(uid, { kind: 'card_video', params: { name: d.name!, recipientKind: d.kind!, language: l, design: d.design!, style: d.style!, wish, mark: !markOff, signature: signLine(d, l) }, key }).catch(() => null);
    if (!started?.ok) {
      if (started && started.error === 'INSUFFICIENT_POINTS') { await env.answer(cbId, c.videoNoPoints); await tg.sendText(chatId, c.videoNoPoints, [[env.walletButton(l)]]); }
      else await env.answer(cbId, c.animFail);
      return;
    }
    await env.answer(cbId, st.pro ? c.videoPro : started.charged === 0 ? c.videoFree : c.videoPaid);
    const note = await tg.sendText(chatId, c.animating, noteKb(l));
    const done = await wait(uid, started.jobId, to.video);
    const bytes = done?.state === 'done' ? await api.file(uid, started.jobId).catch(() => null) : null;
    if (!bytes) { await quiet(tg.editText(chatId, note, c.animFail, noteKb(l))); return; }   // the worker gives the points (or the free one) back
    const kept = await tg.sendVideoKeep(chatId, bytes, markOff ? undefined : c.caption, [[{ text: c.btnAnimate, callbackData: 'c:anim' }]], linkOf(markOff, c.caption));
    if (kept.fileId) await deps.rememberVideo?.(uid, kept.fileId).catch(() => undefined);   // idea 23: the Video tile shares this one
    await quiet(tg.deleteMessage(chatId, note));
    if (!st.pro && started.charged === 0) {   // decision 40: after the free video, invite making one for a friend
      const stars = String(ACTION_PACKS.find((p) => p.id === 'card_video_pack')!.stars);
      await tg.sendText(chatId, c.freeUsedNote.replace('{points}', String(POINT_COSTS.card_video)).replace('{stars}', stars), [[{ text: c.btnForFriend, callbackData: 'c:new' }]]);
    }
  }

  /** The style question: a collage of the three lettering styles written with the name on the chosen design, then the three buttons. When the collage cannot be drawn the question is asked as plain text. */
  async function askStyle(uid: number, chatId: number, l: Lang, d: CardDraft, cancel: string): Promise<void> {
    const c = ct(l);
    const head = (text: string) => (cancel === 'c:x' ? cardStepText(l, 4, text) : text);   // decision 82: the lettering is step 4 of the making
    const plain = async () => {
      if (cancel === 'c:x' && d.msgId !== undefined) { await quiet(tg.deleteMessage(chatId, d.msgId)); delete d.msgId; }   // the design picture it replaces
      await show(chatId, d, cancel === 'c:x' ? 'msgId' : 'promptId', head(c.askStyle), stylesKb(l, cancel));
    };
    if (!d.name || !d.design) { await plain(); return; }
    const started = await api.startJob(uid, { kind: 'card_fonts', params: { name: d.name, design: d.design, language: l }, key: newKey() }).catch(() => null);
    const done = started?.ok ? await wait(uid, started.jobId, to.image) : null;
    const bytes = started?.ok && done?.state === 'done' ? await api.file(uid, started.jobId).catch(() => null) : null;
    if (!bytes) { await plain(); return; }
    const sent = await tg.sendPhoto(chatId, bytes, head(c.askStyle), stylesKb(l, cancel));
    d.fontId = sent.messageId;
    if (cancel === 'c:x' && d.msgId !== undefined) { await quiet(tg.deleteMessage(chatId, d.msgId)); delete d.msgId; }   // the text it replaces
  }

  /** decision 82: the 12 designs as one numbered picture, drawn once per process and then sent by its file_id (the same picture for every language) */
  let designsFileId: string | undefined;
  async function designsPhoto(uid: number, chatId: number, l: Lang, owned: readonly string[], cancel: string): Promise<number | undefined> {
    const caption = cardStepText(l, 3, ct(l).askDesign);
    const kb = designsKb(l, owned, cancel);
    if (designsFileId !== undefined) {
      const id = await quiet(tg.sendPhotoById(chatId, designsFileId, caption, kb));
      if (id) return id;
      designsFileId = undefined;   // the file_id is no longer usable: drawn again below
    }
    const started = await api.startJob(uid, { kind: 'card_designs', params: {}, key: newKey() }).catch(() => null);
    const done = started?.ok ? await wait(uid, started.jobId, to.image) : null;
    const bytes = started?.ok && done?.state === 'done' ? await api.file(uid, started.jobId).catch(() => null) : null;
    if (!bytes) return undefined;
    const sent = await tg.sendPhoto(chatId, bytes, caption, kb);
    if (sent.fileId) designsFileId = sent.fileId;
    return sent.messageId;
  }

  async function showDesigns(chatId: number, l: Lang, d: CardDraft, uid: number): Promise<void> {
    const st = await stateOf(uid);
    const cancel = d.promptId !== undefined ? 'c:xp' : 'c:x';
    if (d.step === 'design') {   // decision 80/82: the design is step 3 of the making, shown as the numbered picture
      const id = await designsPhoto(uid, chatId, l, st.designs, cancel);
      if (id !== undefined) {
        if (d.msgId !== undefined && d.msgId !== id) await quiet(tg.deleteMessage(chatId, d.msgId));   // the text or picture it replaces
        d.msgId = id;
        return;
      }
    }
    await show(chatId, d, surface(d), ct(l).askDesign, designsKb(l, st.designs, cancel));
  }

  // ---- entry points ----
  bot.command('karta', (ctx) => begin(ctx));

  // the name (and a new name): plain text, validated; a command or anything outside the name step goes on to the other handlers
  bot.on('message:text', async (ctx, next) => {
    const text = ctx.message.text;
    if (ctx.chat.type !== 'private' || text.startsWith('/')) return next();
    const uid = ctx.from.id; const chatId = ctx.chat.id; const l = env.langOf(ctx); const c = ct(l);
    const d = await store.get(uid);
    if (d && d.step === 'ptphoto') { await tg.sendText(chatId, ct64(l).ptPhotoNeed, noteKb(l)); return; }   // the selfie is a photo: a text here is not one (nothing is said to be accepted)
    if (d && d.step === 'ptcustom') {   // K7: "I'll write it": the person's own words for the style (200 characters, no link, no @)
      const w = cardOwnWish(text);
      if (!w.ok) { await tg.sendText(chatId, w.reason === 'long' ? ct64(l).ownWishLong : w.reason === 'link' ? ct64(l).ownWishLink : ct64(l).ptCustomAsk, noteKb(l)); return; }
      await quiet(tg.deleteMessage(chatId, ctx.message.message_id));
      d.ptPrompt = w.wish; d.step = 'ptconsent';
      await show(chatId, d, 'msgId', ct64(l).ptConsent, [[{ text: ct64(l).btnConsent, callbackData: 'c:ptok', style: 'primary' }], cancelBtn(l)]);
      await store.set(uid, d);
      return;
    }
    if (!d || (d.step !== 'name' && d.step !== 'rename' && d.step !== 'sign' && d.step !== 'ownwish')) return next();
    if (d.step === 'ownwish') {   // K2: the person's own wish: free, plain text, no link and no @username
      const w = cardOwnWish(text);
      if (!w.ok) { await tg.sendText(chatId, w.reason === 'long' ? ct64(l).ownWishLong : w.reason === 'link' ? ct64(l).ownWishLink : ct64(l).askOwnWish, noteKb(l)); return; }
      await quiet(tg.deleteMessage(chatId, ctx.message.message_id));
      const before = { wish: d.wish, wishIdx: d.wishIdx };
      d.wish = w.wish; d.wishIdx = -1; d.step = 'ready';
      if (d.promptId !== undefined) { await quiet(tg.deleteMessage(chatId, d.promptId)); delete d.promptId; }
      await store.set(uid, d);
      await exclusive2(uid, async () => {
        const ok = await render(uid, chatId, l, d, async () => {   // the blocklist refused it: the card keeps its old wish
          if (before.wish !== undefined) d.wish = before.wish; else delete d.wish;
          d.wishIdx = before.wishIdx;
          await store.set(uid, d);
          await tg.sendText(chatId, ct64(l).ownWishBlocked, noteKb(l));
        });
        return ok;
      });
      return;
    }
    const r = cardName(text);
    if (!r.ok) { await tg.sendText(chatId, r.reason === 'long' ? c.nameLong : c.nameChars, noteKb(l)); return; }
    await quiet(tg.deleteMessage(chatId, ctx.message.message_id));   // the typed name is not left in the chat
    if (d.step === 'name') {
      d.name = r.name;
      d.step = 'kind';
      const before = d.startMsg ? d.msgId : undefined;
      await show(chatId, d, 'msgId', cardStepText(l, 2, c.askKind.replace('{name}', r.name)), kindsKb(l));
      if (before !== undefined && d.msgId !== before) await quiet(tg.deleteMessage(chatId, before));   // the /start message could not take step 2: it is removed, not left with a live button
      await store.set(uid, d);
      return;
    }
    if (d.promptId !== undefined) { await quiet(tg.deleteMessage(chatId, d.promptId)); delete d.promptId; }
    if (d.step === 'sign') d.sign = r.name;   // K1: another name under the card (the recipient is unchanged)
    else d.name = r.name;
    d.step = 'ready';
    await store.set(uid, d);
    await exclusive2(uid, () => render(uid, chatId, l, d));
  });
  /** like `exclusive` for a text update (no button to answer) */
  async function exclusive2<T>(uid: number, fn: () => Promise<T>): Promise<T | undefined> {
    if (busy.has(uid)) return undefined;
    busy.add(uid);
    try { return await fn(); } finally { busy.delete(uid); }
  }

  // K7: the selfie. "Accepted" is said only after the API has stored the file.
  bot.on('message:photo', async (ctx, next) => {
    if (ctx.chat.type !== 'private') return next();
    const uid = ctx.from.id; const chatId = ctx.chat.id; const l = env.langOf(ctx); const t = ct64(l);
    const d = await store.get(uid);
    if (!deps.portrait || !d || d.step !== 'ptphoto') return next();
    await exclusive2(uid, async () => {
      const sizes = ctx.message.photo;
      const pick = [...sizes].reverse().find((s) => (s.file_size ?? 0) <= 2_500_000) ?? sizes[0]!;   // the biggest one the API will take
      const bytes = await tg.downloadPhoto(pick.file_id).catch(() => null);
      const up = bytes ? await api.uploadSelfie(uid, bytes).catch(() => ({ ok: false as const, error: 'UNAVAILABLE' as const })) : null;
      if (!up?.ok) { await tg.sendText(chatId, t.ptPhotoFail, noteKb(l)); return; }
      await quiet(tg.deleteMessage(chatId, ctx.message.message_id));   // the selfie is not left in the chat either
      d.ptRef = up.ref; d.step = 'ptpay';
      const pack = await api.packInvoice(uid, 'portrait', l).catch(() => ({ ok: false as const, error: 'UNAVAILABLE' as const }));
      const pts = String(POINT_COSTS.ai_image); const stars = String(pack.ok ? pack.stars : ACTION_PACKS.find((p) => p.id === 'ai_portrait_pack')!.stars);
      const rows: Button[][] = [[{ text: t.btnPtPoints.replace('{points}', pts), callbackData: 'c:ptgo', style: 'primary' }]];
      if (pack.ok) rows.push([{ text: t.btnPtStars.replace('{stars}', stars), url: pack.link }]);
      rows.push(cancelBtn(l));
      await show(chatId, d, 'msgId', t.ptSelfieOk.replace('{points}', pts).replace('{stars}', stars), rows);
      await store.set(uid, d);
    });
  });

  bot.callbackQuery(/^c:/, async (ctx) => {
    const cb = ctx.callbackQuery;
    const uid = ctx.from.id; const l = env.langOf(ctx); const c = ct(l);
    const chatId = cb.message?.chat.id;
    const [, op, arg] = cb.data.split(':') as [string, string, string | undefined];
    if (op === 'new') { await env.answer(cb.id); if (cb.message && ctx.chat?.type === 'private') await begin(ctx, arg === 's'); return; }   // c:new:s: the /start menu's button (decision 80)
    const d = await store.get(uid);
    if (!d || chatId === undefined) { await staleButton(ctx, l); return; }

    switch (op) {
      case 'x': {   // cancel the card being made
        await env.answer(cb.id);
        await store.set(uid, null);
        for (const id of d.albumIds ?? []) await quiet(tg.deleteMessage(chatId, id));
        if (d.fontId !== undefined) await quiet(tg.deleteMessage(chatId, d.fontId));
        // decision 80: cancelled on the message that was the /start menu: that /start view comes back on it
        if (d.startMsg && env.backToStart && cb.message?.message_id === d.msgId) { await env.backToStart(ctx); return; }
        if (d.msgId !== undefined) await quiet(tg.editText(chatId, d.msgId, c.cancelled, noteKb(l)));
        return;
      }
      case 'xp': {   // close a side question (new name, sign-off, own wish, design list, lettering) and keep the finished card
        await env.answer(cb.id);
        if (d.promptId !== undefined) await quiet(tg.deleteMessage(chatId, d.promptId));
        if (d.fontId !== undefined) await quiet(tg.deleteMessage(chatId, d.fontId));
        delete d.promptId; delete d.fontId; d.step = d.fileId ? 'ready' : d.step;
        await store.set(uid, d);
        return;
      }
      case 'pt': {   // K7: the AI portrait: the four sample pictures, then the style buttons
        if (!deps.portrait || d.step !== 'name') { await staleButton(ctx, l); return; }
        await env.answer(cb.id);
        const t = ct64(l);
        const labels = { cartoon: t.ptCartoon, anime: t.ptAnime, oil: t.ptOil, festive: t.ptFestive };
        d.albumIds = await tg.sendAlbum(chatId, PORTRAIT_STYLES.map((s, i) => ({ bytes: deps.portrait!.samples[s], caption: i === 0 ? t.ptSampleCaption : labels[s] }))).catch(() => []);
        d.step = 'ptstyle';
        const b = PORTRAIT_STYLES.map((s): Button => ({ text: labels[s], callbackData: `c:pts:${s}` }));
        await show(chatId, d, 'msgId', t.ptStyleAsk.replace('{points}', String(POINT_COSTS.ai_image)).replace('{stars}', String(ACTION_PACKS.find((p) => p.id === 'ai_portrait_pack')!.stars)), [b.slice(0, 2), b.slice(2, 4), [{ text: t.btnPtCustom, callbackData: 'c:pts:custom' }], cancelBtn(l)]);
        await store.set(uid, d);
        return;
      }
      case 'pts': {   // the style: a sample style goes on to the consent line, "I'll write it" asks for the words first
        if (!deps.portrait || d.step !== 'ptstyle' || !((PORTRAIT_STYLES as readonly string[]).includes(arg ?? '') || arg === 'custom')) { await staleButton(ctx, l); return; }
        await env.answer(cb.id);
        d.ptStyle = arg as PortraitStyle | 'custom';
        for (const id of d.albumIds ?? []) await quiet(tg.deleteMessage(chatId, id));
        delete d.albumIds;
        if (arg === 'custom') { d.step = 'ptcustom'; await show(chatId, d, 'msgId', ct64(l).ptCustomAsk, [cancelBtn(l)]); }
        else { d.step = 'ptconsent'; await show(chatId, d, 'msgId', ct64(l).ptConsent, [[{ text: ct64(l).btnConsent, callbackData: 'c:ptok', style: 'primary' }], cancelBtn(l)]); }
        await store.set(uid, d);
        return;
      }
      case 'ptok': {   // the consent line is answered: only now the selfie is asked for
        if (d.step !== 'ptconsent') { await staleButton(ctx, l); return; }
        await env.answer(cb.id);
        d.step = 'ptphoto';
        await show(chatId, d, 'msgId', ct64(l).ptPhotoAsk, [cancelBtn(l)]);
        await store.set(uid, d);
        return;
      }
      case 'ptgo': {   // the portrait: 6 points through the API/ledger (Stars come as the same 6 points through the pack), the result is sent when the worker is done
        if (!deps.portrait || d.step !== 'ptpay' || !d.ptRef || !d.ptStyle) { await staleButton(ctx, l); return; }
        await exclusive(ctx, async () => {
          const t = ct64(l);
          const started = await api.startPortrait(uid, { style: d.ptStyle!, ...(d.ptPrompt ? { prompt: d.ptPrompt } : {}), ref: d.ptRef!, language: l, key: newKey() }).catch(() => null);
          if (!started?.ok) {
            if (started && started.error === 'INSUFFICIENT_POINTS') { await env.answer(cb.id, t.ptNoPoints.replace('{points}', String(POINT_COSTS.ai_image))); await tg.sendText(chatId, t.ptNoPoints.replace('{points}', String(POINT_COSTS.ai_image)), [[env.walletButton(l)]]); }
            else if (started && started.error === 'TEXT_BLOCKED') await env.answer(cb.id, ct64(l).ownWishBlocked);
            else await env.answer(cb.id, t.ptFail);
            return;
          }
          await env.answer(cb.id, t.ptDrawing);
          const note = await tg.sendText(chatId, t.ptDrawing, noteKb(l));
          const done = await wait(uid, started.jobId, to.portrait ?? TIMEOUTS.portrait);
          const bytes = done?.state === 'done' ? await api.file(uid, started.jobId).catch(() => null) : null;
          if (!bytes) { await quiet(tg.editText(chatId, note, t.ptFail, noteKb(l))); return; }   // the worker gives the points back
          const st = await stateOf(uid);
          const markOff = st.pro && await store.markOff(uid).catch(() => false);
          await tg.sendPhoto(chatId, bytes, `${t.ptDone}${markOff ? '' : `\n${c.caption}`}`, [[{ text: c.btnForFriend, callbackData: 'c:new' }]], linkOf(markOff, c.caption));   // the portrait is the end of the flow: the one button starts a card for somebody else
          await quiet(tg.deleteMessage(chatId, note));
          await store.set(uid, null);   // the flow is over: the selfie reference is forgotten (the file is deleted by the janitor)
        }, false);
        return;
      }
      case 'k': {   // who the card is for
        await env.answer(cb.id);
        if (d.step !== 'kind' || !CARD_KINDS.includes(arg as CardKind)) return;
        d.kind = arg as CardKind; d.step = 'design'; d.wishIdx = Math.floor(env.rand() * CARD_WISHES[l][d.kind].length);
        await showDesigns(chatId, l, d, uid);
        await store.set(uid, d);
        return;
      }
      case 'd': {   // a design: free ones go on, a premium one needs the Stars unlock first
        const design = CARD_DESIGNS.find((x) => x.id === arg);
        if (!design || (d.step !== 'design' && d.step !== 'ready')) { await staleButton(ctx, l); return; }
        await env.answer(cb.id);
        if (design.premium) {
          const st = await stateOf(uid);
          if (!st.designs.includes(design.id)) {
            const inv = await api.unlock(uid, design.id, l).catch(() => ({ ok: false as const, error: 'UNAVAILABLE' as const }));
            if (!inv.ok) { if (inv.error === 'UNAVAILABLE') await tg.sendText(chatId, c.unlockFail, noteKb(l)); else await showDesigns(chatId, l, d, uid); await store.set(uid, d); return; }
            const t = ct64(l);
            await show(chatId, d, surface(d), t.unlockAskAll.replace('{design}', c.designs[design.id]).replace('{n}', String(CARD_DESIGNS.filter((x) => x.premium).length)), [
              [{ text: t.btnUnlockPoints.replace('{points}', String(POINT_COSTS.all_card_designs)), callbackData: 'c:up' }],
              [{ text: c.btnUnlock.replace('{stars}', String(inv.stars)), url: inv.link, style: 'primary' }], cancelBtn(l, 'c:back'),
            ]);
            await store.set(uid, d);
            return;
          }
        }
        d.design = design.id;
        if (d.step === 'design') {   // while the card is being made: the lettering is next
          d.step = 'style';
          await exclusive(ctx, async () => { await askStyle(uid, chatId, l, d, 'c:x'); }, true);
          await store.set(uid, d);
          return;
        }
        await exclusive(ctx, async () => { await render(uid, chatId, l, d); });   // a finished card: draw it again with the new design
        return;
      }
      case 'up': {   // K4: every premium design for points (the ledger prices and books it; a repeat is told "already yours")
        await env.answer(cb.id);
        const t = ct64(l);
        const r = await api.unlockPoints(uid, newKey()).catch(() => ({ ok: false as const, error: 'UNAVAILABLE' as const }));
        if (r.ok || r.error === 'OWNED') { await showDesigns(chatId, l, d, uid); await tg.sendText(chatId, t.unlockedAll, noteKb(l)); }
        else if (r.error === 'INSUFFICIENT_POINTS') await tg.sendText(chatId, t.unlockNoPoints.replace('{points}', String(POINT_COSTS.all_card_designs)), [[env.walletButton(l)]]);
        else await tg.sendText(chatId, t.unlockPointsFail, noteKb(l));
        await store.set(uid, d);
        return;
      }
      case 'back': {   // from the unlock offer to the design list
        await env.answer(cb.id);
        await showDesigns(chatId, l, d, uid);
        await store.set(uid, d);
        return;
      }
      case 'cont': {   // after paying for a design: the design list again, the new one now open
        await env.answer(cb.id);
        if (d.step === 'ready' && d.promptId === undefined) { d.promptId = await tg.sendText(chatId, c.askDesign, noteKb(l)); }   // replaced by the design list at once
        await showDesigns(chatId, l, d, uid);
        await store.set(uid, d);
        return;
      }
      case 's': {   // the lettering: the picture is next (while making the card, or from "🔤 Shrift" of a finished one)
        if ((d.step !== 'style' && d.step !== 'ready') || !CARD_STYLES.includes(arg as CardStyle)) { await staleButton(ctx, l); return; }
        await env.answer(cb.id);
        d.style = arg as CardStyle;
        if (d.fontId !== undefined) { await quiet(tg.deleteMessage(chatId, d.fontId)); delete d.fontId; }
        if (d.step === 'ready' && d.promptId !== undefined) { await quiet(tg.deleteMessage(chatId, d.promptId)); delete d.promptId; }
        await exclusive(ctx, async () => { await render(uid, chatId, l, d); });
        return;
      }
      case 'go': {   // try again after a failed picture
        await env.answer(cb.id, c.rendering);
        await exclusive(ctx, async () => { await render(uid, chatId, l, d); });
        return;
      }
      case 'tm': {   // decision 82: "✏️ Tahrirlash" on the finished card: the same picture, its keyboard becomes the edit actions
        if (d.step !== 'ready' || cb.message === undefined) { await staleButton(ctx, l); return; }
        await env.answer(cb.id);
        const st = await stateOf(uid);
        await quiet(tg.editButtons(chatId, cb.message.message_id, resultEditKb(l, st, await store.markOff(uid).catch(() => false))));
        return;
      }
      case 'tb': {   // "← Orqaga": the three rows again
        if (d.step !== 'ready' || cb.message === undefined) { await staleButton(ctx, l); return; }
        await env.answer(cb.id);
        await quiet(tg.editButtons(chatId, cb.message.message_id, resultKb(l, await store.markOff(uid).catch(() => false))));
        return;
      }
      case 'other': {   // the next ready-made wish, in place
        if (d.step !== 'ready' || !d.kind) { await staleButton(ctx, l); return; }
        await env.answer(cb.id, c.rendering);
        const n = nextWish(l, d.kind, d.wishIdx);
        d.wishIdx = n.index;
        await exclusive(ctx, async () => { await render(uid, chatId, l, d); });
        return;
      }
      case 'font': {   // K6: the three lettering styles written with the name, on the chosen design
        if (d.step !== 'ready' || !complete(d)) { await staleButton(ctx, l); return; }
        await env.answer(cb.id);
        if (d.promptId !== undefined) { await quiet(tg.deleteMessage(chatId, d.promptId)); delete d.promptId; }
        if (d.fontId !== undefined) { await quiet(tg.deleteMessage(chatId, d.fontId)); delete d.fontId; }
        await exclusive(ctx, async () => { await askStyle(uid, chatId, l, d, 'c:xp'); }, true);
        await store.set(uid, d);
        return;
      }
      case 'edit': {   // K1: what to change: the recipient's name or the sign-off
        if (d.step !== 'ready') { await staleButton(ctx, l); return; }
        await env.answer(cb.id);
        if (d.promptId !== undefined) await quiet(tg.deleteMessage(chatId, d.promptId));
        d.promptId = await tg.sendText(chatId, ct64(l).editAsk, [[{ text: ct64(l).btnEditName, callbackData: 'c:rename' }, { text: ct64(l).btnEditSign, callbackData: 'c:sign' }], cancelBtn(l, 'c:xp')]);
        await store.set(uid, d);
        return;
      }
      case 'sign': {   // the sign-off: another name, none, or the Telegram name again
        if (d.step !== 'ready') { await staleButton(ctx, l); return; }
        await env.answer(cb.id);
        const t = ct64(l);
        const line = signLine(d, l);
        await show(chatId, d, 'promptId', line ? t.signNow.replace('{line}', line) : t.signNone, [[{ text: t.btnSignOther, callbackData: 'c:signo' }], [{ text: t.btnSignOff, callbackData: 'c:sign0' }, { text: t.btnSignMine, callbackData: 'c:signm' }], cancelBtn(l, 'c:xp')]);
        await store.set(uid, d);
        return;
      }
      case 'signo': {
        if (d.step !== 'ready') { await staleButton(ctx, l); return; }
        await env.answer(cb.id);
        d.step = 'sign';
        await show(chatId, d, 'promptId', ct64(l).signPrompt, [cancelBtn(l, 'c:xp')]);
        await store.set(uid, d);
        return;
      }
      case 'sign0':
      case 'signm': {
        if (d.step !== 'ready') { await staleButton(ctx, l); return; }
        await env.answer(cb.id);
        d.sign = op === 'sign0' ? null : cardSignName(ctx.from.first_name);
        if (d.promptId !== undefined) { await quiet(tg.deleteMessage(chatId, d.promptId)); delete d.promptId; }
        await exclusive(ctx, async () => { await render(uid, chatId, l, d); });
        return;
      }
      case 'ow': {   // K2: the person's own wish, free
        if (d.step !== 'ready') { await staleButton(ctx, l); return; }
        await env.answer(cb.id);
        d.step = 'ownwish';
        await show(chatId, d, 'promptId', ct64(l).askOwnWish, [cancelBtn(l, 'c:xp')]);
        await store.set(uid, d);
        return;
      }
      case 'rename': {
        if (d.step !== 'ready') { await staleButton(ctx, l); return; }
        await env.answer(cb.id);
        if (d.promptId !== undefined) await quiet(tg.deleteMessage(chatId, d.promptId));
        d.step = 'rename';
        d.promptId = await tg.sendText(chatId, c.askName, [cancelBtn(l, 'c:xp')]);
        await store.set(uid, d);
        return;
      }
      case 'design': {
        if (d.step !== 'ready') { await staleButton(ctx, l); return; }
        await env.answer(cb.id);
        if (d.promptId !== undefined) await quiet(tg.deleteMessage(chatId, d.promptId));
        d.promptId = await tg.sendText(chatId, c.askDesign, noteKb(l));   // replaced by the design list at once
        await showDesigns(chatId, l, d, uid);
        await store.set(uid, d);
        return;
      }
      case 'mark': {   // Pro only: leave the "@archajon_game" mark and the link off
        const st = await stateOf(uid);
        if (!st.pro || d.step !== 'ready') { await staleButton(ctx, l); return; }
        await store.setMarkOff(uid, !(await store.markOff(uid)));
        await env.answer(cb.id, c.markChanged);
        await exclusive(ctx, async () => { await render(uid, chatId, l, d); });
        return;
      }
      case 'ai': {
        if (!deps.aiWish || d.step !== 'ready' || !d.kind) { await staleButton(ctx, l); return; }
        await exclusive(ctx, async () => {
          const day = cardDay(env.now());
          const free = await store.takeAiFree(uid, day, CARD_AI_FREE_PER_DAY);
          const left = free ? await store.aiFreeLeft(uid, day, CARD_AI_FREE_PER_DAY) : 0;
          const key = newKey();
          const give = () => (free ? store.giveBackAiFree(uid, day).catch(() => {}) : Promise.resolve());
          const started = await api.startJob(uid, { kind: 'card_wish', params: { recipientKind: d.kind!, language: l }, key, free }).catch(() => null);
          if (!started?.ok) {
            await give();
            if (started && started.error === 'INSUFFICIENT_POINTS') { await env.answer(cb.id, c.aiNoPoints); await tg.sendText(chatId, c.aiNoPoints, [[env.walletButton(l)]]); }
            else await env.answer(cb.id, c.aiFailed);
            return;
          }
          await env.answer(cb.id, free ? c.aiLeft.replace('{n}', String(left)) : c.aiPaid);
          const done = await wait(uid, started.jobId, to.wish, { key, lang: l });
          if (done?.state !== 'done' || !done.text) {
            await give();
            await tg.sendText(chatId, done?.state === 'rejected' ? c.aiRejected : c.aiFailed, noteKb(l));   // the point is given back (by the worker for a failure, by the API for a rejection)
            return;
          }
          d.wish = done.text; d.wishIdx = -1;
          await render(uid, chatId, l, d);
        }, false);
        return;
      }
      case 'anim': {   // Pro and the first animation: the full video at once; everybody else sees a cheap watermarked sample first (K3)
        if (d.step !== 'ready' || !complete(d)) { await staleButton(ctx, l); return; }
        await exclusive(ctx, async () => {
          const st = await stateOf(uid);
          if (st.pro || st.videoFree) { await fullVideo(ctx, uid, chatId, l, d, st); return; }
          const t = ct64(l);
          const wish = await lookFor(d, l);
          const started = await api.startJob(uid, { kind: 'card_preview', params: { name: d.name!, recipientKind: d.kind!, language: l, design: d.design!, style: d.style!, wish, mark: true, signature: signLine(d, l) }, key: newKey() }).catch(() => null);
          if (!started?.ok) { await env.answer(cb.id, started && started.error === 'RATE_LIMITED' ? c.tooMany : t.sampleFail); return; }
          await env.answer(cb.id, t.sampling);
          const note = await tg.sendText(chatId, t.sampling, noteKb(l));
          const done = await wait(uid, started.jobId, to.video);
          const bytes = done?.state === 'done' ? await api.file(uid, started.jobId).catch(() => null) : null;
          if (!bytes) { await quiet(tg.editText(chatId, note, t.sampleFail, noteKb(l))); return; }
          const pts = String(POINT_COSTS.card_video);
          const pack = await api.packInvoice(uid, 'video', l).catch(() => ({ ok: false as const, error: 'UNAVAILABLE' as const }));
          const rows: Button[][] = [[{ text: t.btnVideoPoints.replace('{points}', pts), callbackData: 'c:vfull', style: 'primary' }]];
          if (pack.ok) rows.push([{ text: t.btnVideoStars.replace('{stars}', String(pack.stars)), url: pack.link }]);
          rows.push(cancelBtn(l, 'c:xp'));
          const msg = await tg.sendVideo(chatId, bytes, t.sampleCaption.replaceAll('{points}', pts).replaceAll('{stars}', pack.ok ? String(pack.stars) : '8'), rows);
          await quiet(tg.deleteMessage(chatId, note));
          if (d.promptId !== undefined) await quiet(tg.deleteMessage(chatId, d.promptId));
          d.promptId = msg;   // the sample is a side message of the finished card: "cancel" (c:xp) removes it
          await store.set(uid, d);
        }, false);
        return;
      }
      case 'vfull': {   // the full animation after the sample: 2 points (Stars arrive as the same 2 points through the pack)
        if (d.step !== 'ready' || !complete(d)) { await staleButton(ctx, l); return; }
        await exclusive(ctx, async () => {
          if (d.promptId !== undefined) { await quiet(tg.deleteMessage(chatId, d.promptId)); delete d.promptId; await store.set(uid, d); }
          await fullVideo(ctx, uid, chatId, l, d, await stateOf(uid));
        }, false);
        return;
      }
      default:
        await staleButton(ctx, l);
    }
  });

  return { begin };
}

