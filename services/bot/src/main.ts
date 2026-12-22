import { createLookPictures } from './look-pictures.js';
import { readFileSync } from 'node:fs';
import { serve } from '@hono/node-server';
import { Bot, InputFile } from 'grammy';
import postgres from 'postgres';
import { createApp } from './app.js';
import { createBot } from './bot.js';
import { PORTRAIT_STYLES, links, parseKeyRing, type PortraitStyle } from '@archajon/shared';
import { DIGEST_WINDOW_MS, initErrorDigest, installFatalHandlers } from '@archajon/shared/error-digest';
import { reportIncident, splitForIncident, type IncidentSql } from '@archajon/shared/incidents';
import { dispatchIncidents } from './incident-dispatch.js';
import { t, type Lang } from './i18n.js';
import type { Button } from './ports.js';
import { loadEnv } from './config.js';
import { grammyCardTelegram, grammyTelegram, httpApi, httpCardApi, httpGroupGame, httpLedger, httpPoints, httpSanta } from './http-ports.js';
import { pgCardStore } from './card-store.js';
import { createAdminWatcher, pgCursor } from './admin.js';
import { httpAdmin } from './admin-port.js';
import { createNotifier, pgNotifications } from './notifier.js';
import { pgState } from './state.js';
import { pgDrafts } from './drafts.js';
import { createPayWorker, pgPayQueue } from './pay-queue.js';
import { pgSupport } from './support.js';
import { registerWebhook } from './webhook.js';
import { bannerStore } from './banner.js';
import { createGroupGame } from './group-game.js';
import { pgGameStore } from './group-game-store.js';
import { loadTestGuard } from './load-test-guard.js';

const env = loadEnv(process.env);
const sql = postgres(env.DATABASE_URL_BOT, { max: 5, onnotice: () => {} });
// A bare Bot only provides bot.api for the Telegram port; createBot() builds the one that handles updates.
const botApi = new Bot(env.BOT_TOKEN).api;
botApi.config.use(loadTestGuard);   // synthetic load-test people never reach Telegram (owner, 2026-12-21)
const tg = grammyTelegram(botApi, { customEmoji: env.CUSTOM_EMOJI === '1' });
/** The four sample pictures of the AI portrait styles (services/bot/assets/portrait/<style>.jpg), read once at start. */
const portraitSamples = (): Record<PortraitStyle, Uint8Array> => Object.fromEntries(PORTRAIT_STYLES.map((k) => [k, new Uint8Array(readFileSync(new URL(`../assets/portrait/${k}.jpg`, import.meta.url)))])) as Record<PortraitStyle, Uint8Array>;
/** decision 55a: the one button under the owner's pushes that have none of their own */
const openButton = (l: Lang): Button => ({ text: t(l, 'btnOpen'), webApp: links.miniApp(env.PUBLIC_BASE_URL) });
const state = pgState(sql);
const payQueue = pgPayQueue(sql);
const ledger = httpLedger(env.LEDGER_URL, env.INTERNAL_HMAC_KEY);
// decision 81: the group game; its state is in Postgres, its sweeper (30 s guesses, idle end, restart recovery) starts below
const groupGame = createGroupGame({ store: pgGameStore(sql), api: httpGroupGame(env.API_URL, env.INTERNAL_HMAC_KEY), tg, botLink: `https://t.me/${env.BOT_USERNAME}`, log: (m) => console.log(`[group-game] ${m}`) });
const bot = createBot({
  groupGame, state, payQueue, drafts: pgDrafts(sql), ...(env.CARD_CHAT === '1' ? { card: { api: httpCardApi(env.API_URL, env.INTERNAL_HMAC_KEY), tg: grammyCardTelegram(botApi, { customEmoji: env.CUSTOM_EMOJI === '1' }), store: pgCardStore(sql), aiWish: env.CARD_AI_WISH === '1', ...(env.CARD_AI_PORTRAIT === '1' ? { portrait: { samples: portraitSamples() } } : {}) } } : {}), ...(env.START_ANIMATION ? { startAnimation: env.START_ANIMATION } : {}), ...(env.START_BANNER_DIR ? { banners: bannerStore(env.START_BANNER_DIR) } : {}),
  token: env.BOT_TOKEN, username: env.BOT_USERNAME, baseUrl: env.PUBLIC_BASE_URL, tg,
  ledger, api: httpApi(env.API_URL, env.INTERNAL_HMAC_KEY), points: httpPoints(env.API_URL, env.INTERNAL_HMAC_KEY), santa: httpSanta(env.API_URL, env.INTERNAL_HMAC_KEY),
  ...(env.FIELD_KEYS ? { support: pgSupport(sql, parseKeyRing(env.FIELD_KEYS)) } : {}),
  ...(env.OWNER_CHAT_ID ? { admin: { ownerId: env.OWNER_CHAT_ID, port: httpAdmin(env.API_URL, env.INTERNAL_HMAC_KEY, env.OWNER_CHAT_ID) } } : {}),
});
// Decision 47: unexpected errors reach the owner as one grouped summary per 15 minutes (the same chat the other owner alerts go to).
if (env.OWNER_CHAT_ID) initErrorDigest('bot', { send: (text) => { const { title, detail } = splitForIncident(text); return reportIncident(sql as unknown as IncidentSql, { fingerprint: `digest:bot:${Math.floor(Date.now() / DIGEST_WINDOW_MS)}`, severity: 'info', service: 'digest', title, detail }); } });
else console.error('OWNER_CHAT_ID is not set: the bot error summary to the owner is OFF');
installFatalHandlers('bot');
const menuApi = httpApi(env.API_URL, env.INTERNAL_HMAC_KEY);
const app = createApp({ sql, bot, tg, hmacKey: env.INTERNAL_HMAC_KEY, webhookSecret: env.WEBHOOK_SECRET, webhookPathSecret: env.WEBHOOK_PATH_SECRET, state, payQueue, openButton,
  menuButton: async (userId, lang) => { const tree = await menuApi.getTreeByOwner(userId).catch(() => null); await tg.setMenuButton(userId, t(lang, tree ? 'menuButton' : 'menuButtonNew'), links.miniApp(env.PUBLIC_BASE_URL)); }, ...(env.FIELD_KEYS ? { supportStaff: pgSupport(sql, parseKeyRing(env.FIELD_KEYS)) } : {}) });
const notifier = createNotifier({ looks: createLookPictures(tg), store: pgNotifications(sql), tg, baseUrl: env.PUBLIC_BASE_URL, picture: { fetch: (uid, jobId) => httpCardApi(env.API_URL, env.INTERNAL_HMAC_KEY).file(uid, jobId), send: async (chatId, bytes, caption, shareLabel) => {
      const msg = await botApi.sendPhoto(chatId, new InputFile(bytes, 'archa.png'), { caption, reply_markup: { inline_keyboard: [[{ text: shareLabel, switch_inline_query: 'result' }]] } });
      const fileId = msg.photo.at(-1)?.file_id;   // the inline query 'result' sends this picture to a friend (the friend sees it before it is sent)
      if (fileId) await state.setPicture?.(chatId, fileId);
    } }, log: (m) => console.log(`[notifier] ${m}`), isOff: (id) => state.get(id).then((s) => s.notifyOff), langOf: (id) => state.get(id).then((s) => s.lang) });
notifier.start();
groupGame.start();
createPayWorker({
  queue: payQueue, ledger, log: (m) => console.log(`[payments] ${m}`),
  // the owner hears about a payment the ledger never took; with the charge id and user id (no token, no payload) they can replay it (docs/bot/STATUS.md)
  ...(env.OWNER_CHAT_ID ? { alert: (i) => reportIncident(sql as unknown as IncidentSql, { fingerprint: `payment:${i.key}`, severity: 'critical', service: 'payment', title: `To'lov kreditlanmadi: ${i.attempts} urinishdan keyin`, detail: `user ${i.userId} · charge ${i.key.slice(5)} · payment queue` }).then(() => undefined) } : {}),
}).start();
// The one sender of owner alerts (decision 2/16): every incident is sent from here, once, with its admin panel button
if (env.OWNER_CHAT_ID) {
  const ownerChatId = env.OWNER_CHAT_ID;
  let dispatching = false;
  const dispatch = () => { if (dispatching) return; dispatching = true; dispatchIncidents({ sql: sql as unknown as IncidentSql, ownerChatId, adminUrl: env.ADMIN_PANEL_URL ?? `${env.PUBLIC_BASE_URL}/admin/`, log: (m) => console.log(`[incidents] ${m}`),
    send: async (chatId, text, buttons) => { if (tg.sendMessageWithId) return tg.sendMessageWithId(chatId, text, buttons); await tg.sendMessage(chatId, text, buttons); return 0; } })
    .catch((e) => console.error(`[incidents] dispatch failed (${e instanceof Error ? e.name : 'error'})`)).finally(() => { dispatching = false; }); };
  dispatch(); setInterval(dispatch, 30_000);
  createAdminWatcher({ ownerId: env.OWNER_CHAT_ID, admin: httpAdmin(env.API_URL, env.INTERNAL_HMAC_KEY, env.OWNER_CHAT_ID), send: (chatId, text, buttons) => tg.sendMessage(chatId, text, buttons), store: pgCursor(sql, env.OWNER_CHAT_ID), footer: openButton, payQueue: () => payQueue.stats(), summaryHourUtc: env.ADMIN_SUMMARY_HOUR_UTC, log: (m) => console.log(`[admin] ${m}`) }).start();
}
if (env.SET_WEBHOOK_ON_START === '1') {
  // class name only: errors from fetch/grammY can embed the token URL
  registerWebhook(botApi, { baseUrl: env.PUBLIC_BASE_URL, pathSecret: env.WEBHOOK_PATH_SECRET, secret: env.WEBHOOK_SECRET })
    .then(() => console.log('webhook registered'), (e) => console.error('webhook registration failed:', e instanceof Error ? e.name : 'unknown'));
}
serve({ fetch: app.fetch, hostname: '127.0.0.1', port: env.PORT_BOT }, (i) => console.log(`bot listening on 127.0.0.1:${i.port}`));
