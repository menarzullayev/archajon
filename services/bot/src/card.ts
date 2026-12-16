import { randomUUID } from 'node:crypto';
import type { Bot, Context } from 'grammy';
import {
  CARD_AI_FREE_PER_DAY, CARD_DESIGNS, CARD_DESIGN_STARS, CARD_KINDS, CARD_START_LINK, CARD_STYLES, CARD_WISHES, cardName, ct, nextWish,
  type CardDesign, type CardKind, type CardStyle, type Lang,
} from '@archajon/shared';
import type { CardDeps, CardDraft, CardState } from './card-ports.js';
import type { Button } from './ports.js';

/** ARCHA.61: the greeting card made inside the bot chat: name -> who -> design -> lettering -> picture; then another wish, an AI wish, a new name, another design, an animation, sending it on. */

const TIMEOUTS = { image: 90_000, video: 180_000, wish: 60_000 };
const NO_STATE: CardState = { pro: false, designs: [], videoFree: false };
const TASHKENT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent', year: 'numeric', month: '2-digit', day: '2-digit' });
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
  /** the support intake is closed when the card flow starts, so the next text is a name and not a support message */
  cancelSupport?(userId: number): Promise<unknown>;
  now(): Date;
  rand(): number;
  sleep(ms: number): Promise<unknown>;
}

/** Telegram's "message gone / cannot be changed" is not an error of ours: the flow then sends a new message. */
const quiet = async <T>(p: Promise<T>): Promise<T | null> => p.catch((e) => { if (e instanceof Error && e.name === 'BlockedError') throw e; return null; });

export function cardPaidNotice(l: Lang, design: string): { text: string; buttons: Button[][] } | null {
  if (!CARD_DESIGNS.some((d) => d.id === design)) return null;
  const c = ct(l);
  return { text: c.unlocked.replace('{design}', c.designs[design as CardDesign]), buttons: [[{ text: c.btnContinue, callbackData: 'c:cont', style: 'primary' }]] };
}

export function registerCard(bot: Bot, env: CardEnv): { begin(ctx: Context): Promise<void> } {
  const { deps } = env;
  const { api, tg, store } = deps;
  const to = { ...TIMEOUTS, ...deps.timeouts };
  const poll = deps.pollMs ?? 800;
  const busy = new Set<number>();

  const cancelBtn = (l: Lang, data = 'c:x'): Button[] => [{ text: ct(l).btnCancel, callbackData: data }];
  const kindsKb = (l: Lang): Button[][] => {
    const b = CARD_KINDS.map((k): Button => ({ text: ct(l).kinds[k], callbackData: `c:k:${k}` }));
    return [b.slice(0, 2), b.slice(2, 4), b.slice(4, 6), b.slice(6), cancelBtn(l)];
  };
  const designsKb = (l: Lang, owned: readonly string[], cancel: string): Button[][] => {
    const c = ct(l);
    const b = CARD_DESIGNS.map((d): Button => ({ text: !d.premium ? c.designs[d.id] : owned.includes(d.id) ? `✨ ${c.designs[d.id]}` : `🔒 ${c.designs[d.id]} ⭐${CARD_DESIGN_STARS}`, callbackData: `c:d:${d.id}` }));
    return [b.slice(0, 2), b.slice(2, 4), b.slice(4, 6), b.slice(6, 8), cancelBtn(l, cancel)];
  };
  const stylesKb = (l: Lang): Button[][] => [CARD_STYLES.map((s): Button => ({ text: ct(l).styles[s], callbackData: `c:s:${s}` })), cancelBtn(l)];
  const resultKb = (l: Lang, st: CardState, markOff: boolean): Button[][] => {
    const c = ct(l);
    const rows: Button[][] = [
      [{ text: c.btnShare, switchInline: 'card', style: 'primary' }],
      deps.aiWish ? [{ text: c.btnOtherWish, callbackData: 'c:other' }, { text: c.btnAiWish, callbackData: 'c:ai' }] : [{ text: c.btnOtherWish, callbackData: 'c:other' }],
      [{ text: c.btnRename, callbackData: 'c:rename' }, { text: c.btnDesign, callbackData: 'c:design' }],
      [{ text: c.btnAnimate, callbackData: 'c:anim' }],
    ];
    if (st.pro) rows.push([{ text: markOff ? c.markOff : c.markOn, callbackData: 'c:mark' }]);   // only Pro may switch the mark off
    return rows;
  };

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

  async function begin(ctx: Context): Promise<void> {
    const uid = ctx.from!.id; const chatId = ctx.chat!.id; const l = env.langOf(ctx);
    if (ctx.chat!.type !== 'private') {
      await tg.sendText(chatId, ct(l).privateOnly, [[{ text: ct(l).menuCard, url: `${env.botLink}?start=card` }]]);
      return;
    }
    await env.cancelSupport?.(uid).catch(() => {});
    const old = await store.get(uid);
    if (old?.promptId !== undefined) await quiet(tg.deleteMessage(chatId, old.promptId));
    const d: CardDraft = { step: 'name', wishIdx: 0 };
    d.msgId = await tg.sendText(chatId, ct(l).askName, [cancelBtn(l)]);
    await store.set(uid, d);
  }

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
  async function render(uid: number, chatId: number, l: Lang, d: CardDraft): Promise<boolean> {
    const c = ct(l);
    if (!complete(d)) return false;
    const wish = await lookFor(d, l);
    const st = await stateOf(uid);
    const markOff = st.pro && await store.markOff(uid).catch(() => false);
    const caption = markOff ? undefined : c.caption.replace('{link}', CARD_START_LINK);
    const first = d.step !== 'ready';
    if (first) await show(chatId, d, 'msgId', c.rendering, []);
    const fail = async () => {
      if (first) await show(chatId, d, 'msgId', c.renderFail, [[{ text: c.btnRetry, callbackData: 'c:go', style: 'primary' }], cancelBtn(l)]);
      else await tg.sendText(chatId, c.renderFail, [[{ text: c.btnRetry, callbackData: 'c:go' }]]);
      await store.set(uid, d);
      return false;
    };
    const started = await api.startJob(uid, { kind: 'card_image', params: { name: d.name, recipientKind: d.kind, language: l, design: d.design, style: d.style, wish, mark: !markOff }, key: newKey() }).catch(() => null);
    if (!started?.ok) return fail();
    const done = await wait(uid, started.jobId, to.image);
    if (done?.state !== 'done') return fail();
    const bytes = await api.file(uid, started.jobId).catch(() => null);
    if (!bytes) return fail();
    const kb = resultKb(l, st, markOff);
    let placed: { fileId: string } | null = null;
    if (!first && d.msgId !== undefined) placed = await quiet(tg.editPhoto(chatId, d.msgId, bytes, caption, kb));
    if (placed) {
      if (placed.fileId) d.fileId = placed.fileId;
    } else {
      const sent = await tg.sendPhoto(chatId, bytes, caption, kb);
      if (d.msgId !== undefined) await quiet(tg.deleteMessage(chatId, d.msgId));   // the wizard's text (or the photo that could not be edited)
      d.msgId = sent.messageId; d.fileId = sent.fileId;
    }
    if (d.promptId !== undefined) { await quiet(tg.deleteMessage(chatId, d.promptId)); delete d.promptId; }
    if (caption !== undefined) d.caption = caption; else delete d.caption;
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

  async function showDesigns(chatId: number, l: Lang, d: CardDraft, uid: number): Promise<void> {
    const st = await stateOf(uid);
    await show(chatId, d, surface(d), ct(l).askDesign, designsKb(l, st.designs, d.promptId !== undefined ? 'c:xp' : 'c:x'));
  }

  // ---- entry points ----
  bot.command('karta', (ctx) => begin(ctx));

  // the name (and a new name): plain text, validated; a command or anything outside the name step goes on to the other handlers
  bot.on('message:text', async (ctx, next) => {
    const text = ctx.message.text;
    if (ctx.chat.type !== 'private' || text.startsWith('/')) return next();
    const uid = ctx.from.id; const chatId = ctx.chat.id; const l = env.langOf(ctx); const c = ct(l);
    const d = await store.get(uid);
    if (!d || (d.step !== 'name' && d.step !== 'rename')) return next();
    const r = cardName(text);
    if (!r.ok) { await tg.sendText(chatId, r.reason === 'long' ? c.nameLong : c.nameChars); return; }
    await quiet(tg.deleteMessage(chatId, ctx.message.message_id));   // the typed name is not left in the chat
    d.name = r.name;
    if (d.step === 'name') {
      d.step = 'kind';
      await show(chatId, d, 'msgId', c.askKind.replace('{name}', r.name), kindsKb(l));
      await store.set(uid, d);
      return;
    }
    if (d.promptId !== undefined) { await quiet(tg.deleteMessage(chatId, d.promptId)); delete d.promptId; }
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

  bot.callbackQuery(/^c:/, async (ctx) => {
    const cb = ctx.callbackQuery;
    const uid = ctx.from.id; const l = env.langOf(ctx); const c = ct(l);
    const chatId = cb.message?.chat.id;
    const [, op, arg] = cb.data.split(':') as [string, string, string | undefined];
    if (op === 'new') { await env.answer(cb.id); if (cb.message && ctx.chat?.type === 'private') await begin(ctx); return; }
    const d = await store.get(uid);
    if (!d || chatId === undefined) { await env.answer(cb.id, c.stale); return; }

    switch (op) {
      case 'x': {   // cancel the card being made
        await env.answer(cb.id);
        await store.set(uid, null);
        if (d.msgId !== undefined) await quiet(tg.editText(chatId, d.msgId, c.cancelled, []));
        return;
      }
      case 'xp': {   // close a side question (new name, design list) and keep the finished card
        await env.answer(cb.id);
        if (d.promptId !== undefined) await quiet(tg.deleteMessage(chatId, d.promptId));
        delete d.promptId; d.step = d.fileId ? 'ready' : d.step;
        await store.set(uid, d);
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
        if (!design || (d.step !== 'design' && d.step !== 'ready')) { await env.answer(cb.id, c.stale); return; }
        await env.answer(cb.id);
        if (design.premium) {
          const st = await stateOf(uid);
          if (!st.designs.includes(design.id)) {
            const inv = await api.unlock(uid, design.id, l).catch(() => ({ ok: false as const, error: 'UNAVAILABLE' as const }));
            if (!inv.ok) { if (inv.error === 'UNAVAILABLE') await tg.sendText(chatId, c.unlockFail); else await showDesigns(chatId, l, d, uid); await store.set(uid, d); return; }
            await show(chatId, d, surface(d), c.unlockAsk.replace('{design}', c.designs[design.id]).replace('{stars}', String(inv.stars)), [
              [{ text: c.btnUnlock.replace('{stars}', String(inv.stars)), url: inv.link, style: 'primary' }], cancelBtn(l, 'c:back'),
            ]);
            await store.set(uid, d);
            return;
          }
        }
        d.design = design.id;
        if (d.step === 'design') {   // while the card is being made: the lettering is next
          d.step = 'style';
          await show(chatId, d, 'msgId', c.askStyle, stylesKb(l));
          await store.set(uid, d);
          return;
        }
        await exclusive(ctx, async () => { await render(uid, chatId, l, d); });   // a finished card: draw it again with the new design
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
        if (d.step === 'ready' && d.promptId === undefined) { d.promptId = await tg.sendText(chatId, c.askDesign, []); }
        await showDesigns(chatId, l, d, uid);
        await store.set(uid, d);
        return;
      }
      case 's': {   // the lettering: the picture is next
        if (d.step !== 'style' || !CARD_STYLES.includes(arg as CardStyle)) { await env.answer(cb.id, c.stale); return; }
        await env.answer(cb.id);
        d.style = arg as CardStyle;
        await exclusive(ctx, async () => { await render(uid, chatId, l, d); });
        return;
      }
      case 'go': {   // try again after a failed picture
        await env.answer(cb.id, c.rendering);
        await exclusive(ctx, async () => { await render(uid, chatId, l, d); });
        return;
      }
      case 'other': {   // the next ready-made wish, in place
        if (d.step !== 'ready' || !d.kind) { await env.answer(cb.id, c.stale); return; }
        await env.answer(cb.id, c.rendering);
        const n = nextWish(l, d.kind, d.wishIdx);
        d.wishIdx = n.index;
        await exclusive(ctx, async () => { await render(uid, chatId, l, d); });
        return;
      }
      case 'rename': {
        if (d.step !== 'ready') { await env.answer(cb.id, c.stale); return; }
        await env.answer(cb.id);
        if (d.promptId !== undefined) await quiet(tg.deleteMessage(chatId, d.promptId));
        d.step = 'rename';
        d.promptId = await tg.sendText(chatId, c.askName, [cancelBtn(l, 'c:xp')]);
        await store.set(uid, d);
        return;
      }
      case 'design': {
        if (d.step !== 'ready') { await env.answer(cb.id, c.stale); return; }
        await env.answer(cb.id);
        if (d.promptId !== undefined) await quiet(tg.deleteMessage(chatId, d.promptId));
        d.promptId = await tg.sendText(chatId, c.askDesign, []);
        await showDesigns(chatId, l, d, uid);
        await store.set(uid, d);
        return;
      }
      case 'mark': {   // Pro only: leave the "@archajon_game" mark and the link off
        const st = await stateOf(uid);
        if (!st.pro || d.step !== 'ready') { await env.answer(cb.id, c.stale); return; }
        await store.setMarkOff(uid, !(await store.markOff(uid)));
        await env.answer(cb.id, c.markChanged);
        await exclusive(ctx, async () => { await render(uid, chatId, l, d); });
        return;
      }
      case 'ai': {
        if (!deps.aiWish || d.step !== 'ready' || !d.kind) { await env.answer(cb.id, c.stale); return; }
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
            await tg.sendText(chatId, done?.state === 'rejected' ? c.aiRejected : c.aiFailed);   // the point is given back (by the worker for a failure, by the API for a rejection)
            return;
          }
          d.wish = done.text; d.wishIdx = -1;
          await render(uid, chatId, l, d);
        }, false);
        return;
      }
      case 'anim': {
        if (d.step !== 'ready' || !complete(d)) { await env.answer(cb.id, c.stale); return; }
        await exclusive(ctx, async () => {
          const st = await stateOf(uid);
          const wish = await lookFor(d, l);
          const markOff = st.pro && await store.markOff(uid).catch(() => false);
          const key = newKey();
          const started = await api.startJob(uid, { kind: 'card_video', params: { name: d.name!, recipientKind: d.kind!, language: l, design: d.design!, style: d.style!, wish, mark: !markOff }, key }).catch(() => null);
          if (!started?.ok) {
            if (started && started.error === 'INSUFFICIENT_POINTS') { await env.answer(cb.id, c.videoNoPoints); await tg.sendText(chatId, c.videoNoPoints, [[env.walletButton(l)]]); }
            else await env.answer(cb.id, c.animFail);
            return;
          }
          await env.answer(cb.id, st.pro ? c.videoPro : started.charged === 0 ? c.videoFree : c.videoPaid);
          const note = await tg.sendText(chatId, c.animating);
          const done = await wait(uid, started.jobId, to.video);
          const bytes = done?.state === 'done' ? await api.file(uid, started.jobId).catch(() => null) : null;
          if (!bytes) { await quiet(tg.editText(chatId, note, c.animFail, [])); return; }   // the worker gives the points (or the free one) back
          await tg.sendVideo(chatId, bytes, markOff ? undefined : c.caption.replace('{link}', CARD_START_LINK), [[{ text: c.btnAnimate, callbackData: 'c:anim' }]]);
          await quiet(tg.deleteMessage(chatId, note));
        }, false);
        return;
      }
      default:
        await env.answer(cb.id, c.stale);
    }
  });

  return { begin };
}

