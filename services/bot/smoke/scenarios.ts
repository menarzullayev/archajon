// The smoke scenarios. The same list runs against the REAL Telegram (real-bot.smoke.ts, BOT_SMOKE=1) and against a local fake Bot API server
// (test/smoke-harness.test.ts, part of `pnpm check`). A scenario throws when something is wrong; the token never reaches an error message.
import { createBot } from '../src/bot.js';
import { t, type Lang } from '../src/i18n.js';
import { memoryState } from '../src/state.js';
import { BlockedError, type Button, type TelegramPort } from '../src/ports.js';
import { FakeApiForSmoke, FakeLedgerForSmoke } from './fakes.js';

export interface SmokeCtx {
  /** the delivery layer under test: grammyTelegram(real or fake Bot API) */
  tg: TelegramPort;
  chatId: number;
  baseUrl: string;
  /** Telegram file_id or https URL for the /start animation; absent: the animation step is reported as not tested */
  animation?: string | undefined;
}
export interface Call { method: 'sendMessage' | 'sendAnimation' | 'answerCallbackQuery' | 'editMessageText'; text?: string; buttons?: Button[][] | undefined; animation?: string }
export interface Scenario { name: string; run(ctx: SmokeCtx): Promise<string | void> }

const TREE_ID = '3f2b8c1e-5a47-4d0e-9b6a-1c2d3e4f5a6b';
let seq = 900_000_000;
const from = (id: number) => ({ id, is_bot: false, first_name: 'Smoke', language_code: 'en' });
const message = (chatId: number, text: string) => ({ update_id: ++seq, message: { message_id: ++seq, date: Math.floor(Date.now() / 1000), chat: { id: chatId, type: 'private', first_name: 'Smoke' }, from: from(chatId), text,
  ...(text.startsWith('/') ? { entities: [{ type: 'bot_command', offset: 0, length: text.split(/\s/)[0]!.length }] } : {}) } });
const callback = (chatId: number, data: string) => ({ update_id: ++seq, callback_query: { id: String(++seq), from: from(chatId), chat_instance: 'smoke', data,
  message: { message_id: ++seq, date: Math.floor(Date.now() / 1000), chat: { id: chatId, type: 'private', first_name: 'Smoke' }, from: { id: 1, is_bot: true, first_name: 'Bot' }, text: 'x' } } });

/** A bot built from the real code, delivering through ctx.tg; every call and every delivery failure is recorded. */
function harness(ctx: SmokeCtx, o: { animation?: string | undefined } = {}) {
  const calls: Call[] = []; const failures: string[] = [];
  const wrap = <A extends unknown[]>(method: Call['method'], rec: (...a: A) => Call, fn: (...a: A) => Promise<void>) => async (...a: A) => {
    calls.push(rec(...a));
    try { await fn(...a); } catch (e) { failures.push(`${method}: ${e instanceof BlockedError ? 'blocked' : e instanceof Error ? e.name : 'error'}`); throw e; }
  };
  const tg: TelegramPort = {
    ...ctx.tg,
    sendMessage: wrap('sendMessage', (_c: number, text: string, buttons?: Button[][]) => ({ method: 'sendMessage', text, buttons }), (c, x, b) => ctx.tg.sendMessage(c, x, b)),
    sendAnimation: wrap('sendAnimation', (_c: number, animation: string, text: string, buttons?: Button[][]) => ({ method: 'sendAnimation', animation, text, buttons }), (c, a, x, b) => ctx.tg.sendAnimation(c, a, x, b).then(() => undefined)),
    // ARCHA.58: an edit is recorded as 'editMessageText' (also for a caption); a refusal (too old) is an answer, not a failure
    editMessage: async (c: number, m: number, text: string, buttons: Button[][], media: boolean) => { calls.push({ method: 'editMessageText', text, buttons }); return ctx.tg.editMessage(c, m, text, buttons, media); },
    answerCallbackQuery: wrap('answerCallbackQuery', (_id: string, text?: string) => ({ method: 'answerCallbackQuery', ...(text ? { text } : {}) }), (id, x) => ctx.tg.answerCallbackQuery(id, x)),
  };
  const api = new FakeApiForSmoke({ treeId: TREE_ID, title: 'Smoke tree', guessCount: 0, ownerName: 'Smokey', ownerId: 1 });
  const bot = createBot({ token: '1:smoke', username: 'smoke_bot', baseUrl: ctx.baseUrl, tg, ledger: new FakeLedgerForSmoke(), api, state: memoryState(),
    ...(o.animation ? { startAnimation: o.animation } : {}) });
  const send = async (update: object) => { await bot.handleUpdate(update as never); if (failures.length) throw new Error(`Telegram refused: ${failures.join('; ')}`); };
  return { calls, send, texts: () => calls.filter((c) => c.method !== 'answerCallbackQuery').map((c) => c.text ?? '') };
}
const check = (ok: boolean, what: string) => { if (!ok) throw new Error(what); };
const hasButton = (c: Call | undefined, pred: (b: Button) => boolean) => (c?.buttons ?? []).flat().some(pred);

export const SCENARIOS: Scenario[] = [
  {
    name: '/start sends the first message with a web_app button and the language buttons',
    async run(ctx) {
      const h = harness(ctx);
      await h.send(message(ctx.chatId, '/start'));
      const c = h.calls.find((x) => x.method === 'sendMessage');
      check(!!c?.text?.includes(t('uz', 'startPitch')), 'first message is the Uzbek pitch (nobody chose a language yet)');
      check(hasButton(c, (b) => 'webApp' in b), 'the primary button is a web_app');
      check(hasButton(c, (b) => 'callbackData' in b && b.callbackData.startsWith('lang:')), 'language buttons are there');
    },
  },
  {
    name: '/start with START_ANIMATION sends the animation with the pitch as caption',
    async run(ctx) {
      if (!ctx.animation) return 'NOT TESTED: set BOT_SMOKE_ANIMATION (a file_id or https URL) to test the animation';
      const h = harness(ctx, { animation: ctx.animation });
      await h.send(message(ctx.chatId, '/start'));
      const c = h.calls.find((x) => x.method === 'sendAnimation');
      check(!!c && c.animation === ctx.animation && !!c.text?.includes(t('uz', 'startPitch')), 'animation sent with the pitch as caption');
      // when Telegram refuses the animation the bot falls back to text: that is a delivered message but NOT a pass of this step
      check(!h.calls.some((x) => x.method === 'sendMessage'), 'the bot fell back to text: Telegram did not accept the animation');
    },
  },
  {
    name: 'language switch: the choice is answered, the first message is shown again in it, and /privacy follows it',
    async run(ctx) {
      const h = harness(ctx);
      await h.send(callback(ctx.chatId, 'lang:ru:s'));
      const l: Lang = 'ru';
      // the made-up message id cannot be edited by a real Telegram: then the first message is sent again
      check(h.calls.some((x) => (x.method === 'sendMessage' || x.method === 'editMessageText') && !!x.text?.includes(t(l, 'startPitch'))), 'first message shown again in Russian');
      check(h.calls.some((x) => x.method === 'answerCallbackQuery' && x.text === t(l, 'langSet')), 'the callback is answered in Russian');
      await h.send(message(ctx.chatId, '/privacy'));
      check(h.texts().at(-1)!.startsWith(t(l, 'privacy')), '/privacy now speaks Russian');
    },
  },
  {
    name: '/privacy answers with the policy link and the export and delete buttons',
    async run(ctx) {
      const h = harness(ctx);
      await h.send(message(ctx.chatId, '/privacy'));
      const c = h.calls.at(-1);
      check(!!c?.text?.includes(`${ctx.baseUrl}/privacy`), 'the policy URL is in the text');
      check(hasButton(c, (b) => 'webApp' in b && b.webApp.includes('startapp=export')) && hasButton(c, (b) => 'webApp' in b && b.webApp.includes('startapp=delete')), 'export and delete buttons');
    },
  },
  {
    name: '/stop confirms and offers one button that turns notifications back on; the button works',
    async run(ctx) {
      const h = harness(ctx);
      await h.send(message(ctx.chatId, '/stop'));
      const c = h.calls.at(-1);
      check(c?.text === t('uz', 'stopDone'), '/stop confirmation');
      check(hasButton(c, (b) => 'callbackData' in b && b.callbackData === 'notif:on'), 'resume button');
      await h.send(callback(ctx.chatId, 'notif:on'));
      check(h.calls.some((x) => x.method === 'answerCallbackQuery' && x.text === t('uz', 'resumeDone')), 'resume is answered');
    },
  },
  {
    name: 'deep link tree_<uuid> greets with the owner name and a guess button',
    async run(ctx) {
      const h = harness(ctx);
      await h.send(message(ctx.chatId, `/start tree_${TREE_ID}`));
      const c = h.calls.at(-1);
      check(c?.text === t('uz', 'startTreeNamed').replace('{name}', 'Smokey'), 'greeting names the owner');
      check(hasButton(c, (b) => 'webApp' in b && b.webApp.includes(`startapp=tree_${TREE_ID}`)), 'guess button opens the tree');
    },
  },
  // decision 55a: appended (the harness test indexes SCENARIOS[0] and [1]); test/smoke-harness.test.ts checks every message ANY scenario sends
  {
    name: 'every command in the private chat answers with at least one button, also a made-up one and a plain text',
    async run(ctx) {
      const h = harness(ctx);
      // ten commands at most: the 11th in a minute is ignored on purpose (the command limit)
      for (const text of ['/help', '/karta', '/archa', '/qorbobo', '/sir', '/privacy', '/stop', '/lang', '/maktub', '/zzz', 'salom']) {
        const before = h.calls.length;
        await h.send(message(ctx.chatId, text));
        const sent = h.calls.slice(before).filter((x) => x.method === 'sendMessage' || x.method === 'sendAnimation');
        if (text.startsWith('/')) check(sent.length > 0, `${text} is answered`);   // a plain text with no step waiting for it is left alone (nothing sent, nothing to check)
        for (const c of sent) check(hasButton(c, () => true), `${text}: the reply has a button`);
      }
    },
  },
  {
    name: 'a button nobody serves rewrites its message into one short line with the Open button, and a list\'s middle button only answers',
    async run(ctx) {
      const h = harness(ctx);
      await h.send(callback(ctx.chatId, 'old:button:from:a:past:build'));
      const e = h.calls.find((x) => x.method === 'editMessageText');
      check(e?.text === t('uz', 'uiStaleButton'), 'the old message says the button expired');
      check(hasButton(e, (b) => 'webApp' in b), 'and carries the Mini App button');
      check(h.calls.some((x) => x.method === 'answerCallbackQuery'), 'the press is answered');
      const before = h.calls.length;
      await h.send(callback(ctx.chatId, 'pg:noop'));
      check(!h.calls.slice(before).some((x) => x.method !== 'answerCallbackQuery'), 'the page number button changes nothing');
    },
  },
];
