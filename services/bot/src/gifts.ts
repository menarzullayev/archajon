// Decision 53: the receiver of a gift answers it from the chat. The "gift received" push carries a "Javob yozish" button (`gr:<order id>`); it starts a short step
// (the draft `gift:<order id>`), the next text message is the reply (200 characters at most), the API stores it once and tells the sender. The sender is never named here.
import type { Bot, Context } from 'grammy';
import { t, type Lang } from './i18n.js';
import { GiftError, type Button, type DraftPort, type GiftsApi, type TelegramPort } from './ports.js';
import { views, type OpenFn, type View } from './views.js';

export const GIFT_REPLY_MAX_CHARS = 200;
const ORDER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STEP = 'gift:';

export interface GiftReplyDeps {
  api: GiftsApi;
  drafts: DraftPort;
  tg: TelegramPort;
  langOf: (ctx: Context) => Lang;
  isPrivate: (ctx: Context) => boolean;
  reply: (ctx: Context, text: string, buttons?: Button[][]) => Promise<void>;
  /** rewrites the message a button was pressed on; false = it cannot be edited */
  editHere: (ctx: Context, text: string, buttons: Button[][]) => Promise<boolean>;
  openFor: (ctx: Context) => OpenFn;
}

const cancelRow = (l: Lang): Button[][] => [[{ text: t(l, 'btnLtCancel'), callbackData: 'gr:x' }]];

export function registerGiftReply(bot: Bot, d: GiftReplyDeps): void {
  const say = (ctx: Context, v: View) => d.reply(ctx, v.text, v.buttons);

  bot.callbackQuery(/^gr:/, async (ctx) => {
    const l = d.langOf(ctx);
    const data = ctx.callbackQuery.data;
    try {
      if (!ctx.callbackQuery.message || !d.isPrivate(ctx)) return;
      if (data === 'gr:x') {
        await d.drafts.clear(ctx.from.id);
        const v = views.info(l, d.openFor(ctx), 'ltCancelled');
        if (!(await d.editHere(ctx, v.text, v.buttons))) await say(ctx, v);
        return;
      }
      const id = data.slice(3);
      if (!ORDER_ID.test(id)) {   // decision 55b: a button we cannot serve: the old message becomes the one stale line
        const v = views.stale(l, d.openFor(ctx));
        if (!(await d.editHere(ctx, v.text, v.buttons))) await say(ctx, v);
        return;
      }
      await d.drafts.begin(ctx.from.id, STEP + id.toLowerCase(), '');
      await d.reply(ctx, t(l, 'giftReplyAsk'), cancelRow(l));
    } finally {
      await d.tg.answerCallbackQuery(ctx.callbackQuery.id);
    }
  });

  // the text of the reply: a plain private message while the gift step waits for it; anything else goes on to the other handlers (letters, support)
  bot.on('message:text', async (ctx, next) => {
    if (!d.isPrivate(ctx) || ctx.message.text.startsWith('/')) return next();
    const dr = await d.drafts.get(ctx.from.id).catch(() => null);
    if (!dr || !dr.target.startsWith(STEP)) return next();
    const l = d.langOf(ctx);
    const text = ctx.message.text.trim();
    if (!text || [...text].length > GIFT_REPLY_MAX_CHARS) return d.reply(ctx, t(l, 'giftReplyTooLong'), cancelRow(l));
    try {
      await d.api.reply(ctx.from.id, dr.target.slice(STEP.length), text);
    } catch (e) {
      const code = e instanceof GiftError ? e.code : '';
      if (code === 'TEXT_BLOCKED' || code === 'INVALID_BODY') return d.reply(ctx, t(l, 'giftReplyBlocked'), cancelRow(l));   // the step stays: the person writes it differently
      if (code === 'ALREADY_REPLIED' || code === 'NOT_FOUND') {
        await d.drafts.clear(ctx.from.id);   // nothing more can be done with this gift: the step ends
        return say(ctx, views.info(l, d.openFor(ctx), code === 'ALREADY_REPLIED' ? 'giftReplyAlready' : 'giftReplyGone'));
      }
      return d.reply(ctx, t(l, 'tempError'), cancelRow(l));   // a hiccup keeps the step: the person writes again
    }
    await d.drafts.clear(ctx.from.id);
    return say(ctx, views.info(l, d.openFor(ctx), 'giftReplySent'));
  });
}
