import { createHmac } from 'node:crypto';
import { LEGAL_VERSION } from '@archajon/shared';
import { OPS, type Op } from '../src/openapi.ts';
import { call, type Env } from './helpers.ts';

export const INTERNAL_KEY = 'internal-hmac-key-test';
export const UUID0 = '00000000-0000-4000-8000-000000000001';
export const opKey = (o: Pick<Op, 'method' | 'path'>) => `${o.method} ${o.path}`;

/** A concrete URL for an operation; `over` replaces named path parameters. */
export function urlOf(o: Op, over: Record<string, string> = {}): string {
  return o.path.replace(/:(\w+)/g, (_m, n: string) => over[n] ?? (o.params?.[n] === 'uuid' ? UUID0 : n === 'chatId' ? '-1001' : '1'));
}

export const signedHeaders = (raw: string, o: { ts?: number; key?: string; nowMs?: number } = {}) => {
  const ts = String(o.ts ?? Math.floor((o.nowMs ?? Date.now()) / 1000));
  return { 'x-internal-timestamp': ts, 'x-internal-signature': createHmac('sha256', o.key ?? INTERNAL_KEY).update(`${ts}.${raw}`).digest('hex') };
};

/** Calls an /internal operation with a valid signature taken at the app's clock. */
export function internalCall(env: Env, method: string, path: string, body?: unknown, o: { ts?: number; key?: string } = {}) {
  const raw = body === undefined ? '' : JSON.stringify(body);
  return call(env, method, path, { ...(body === undefined ? {} : { raw }), headers: signedHeaders(raw, { ...o, nowMs: env.clock.ms }) });
}

/** A body every strict schema accepts (the request passes validation; whether the action then succeeds is not the point). */
export const VALID_BODY: Record<string, unknown> = {
  'post /v1/me/friend-requests': { userId: 2 },
  'post /v1/me/blocks': { userId: 2 },
  'post /v1/me/invite-links': { source: 'story' },
  'post /v1/teams': { title: 'Sinf' },
  'post /v1/teams/:id/invites': {},
  'post /v1/invite/accept': { code: 'SAMPLE0001' },
  'post /v1/me/invite-links/revoke': { code: 'SAMPLE0001' },
  'post /v1/team-invites/join': { code: 'SAMPLE0001' },
  'patch /v1/teams/:id/members/:userId': { role: 'admin' },
  'post /v1/auth': { initData: 'x' },
  'post /v1/auth/oidc': { code: 'auth-code-0001', codeVerifier: 'v'.repeat(43), redirectUri: 'https://admin.example.org/', nonce: 'n'.repeat(16) },
  'put /v1/me': { region: 'samarqand' },
  'post /v1/santa/rooms': { title: 'Oila' },
  'post /v1/santa/rooms/join': { code: 'AAAAAAAAAA' },
  'put /v1/santa/rooms/:id/wish': { wish: 'Kitob' },
  'put /v1/santa/rooms/:id/exclusions': { pairs: [] },
  'post /internal/santa/group-rooms': { chatId: -9000000000777, organizerId: 1 },
  'put /v1/me/look': { theme: 'night' },
  'put /v1/me/draft-progress': { answered: 4 },
  'put /v1/me/current-tree': { treeId: '6f1b2d3e-1111-4222-8333-444455556666' },
  'put /v1/me/notification-prefs': { friendAnswers: true },
  'post /internal/group-game/questions': { lang: 'uz', userIds: [1, 2] },
  'post /internal/find-number': { uid: 1, n: '123456' },
  'put /internal/channel-trees/:chatId': { ownerId: 1 },
  'post /internal/group-game/reward': { gameId: '0b6f1c1e-3f0e-4c58-9a57-2a0d7c1e9f10', userId: 1, place: 1 },
  'post /v1/looks/invoice': { item: 'look_theme_aurora' },
  'post /v1/looks/buy-with-points': { item: 'look_theme_aurora' },
  'put /v1/trees/:id/ornament': { slot: 1, branch: 1, color: '#e53935' },
  'put /v1/trees/:id/visibility': { visibility: 'unlisted' },
  'put /v1/trees/:id/find-number': { on: true },
  'put /v1/trees/:id/round': { round: 1 },
  'post /v1/trees/:id/rounds': { questions: Array.from({ length: 10 }, (_, i) => ({ body: 'Savol matrix ' + (i + 1) + ' qanday?', options: ['a', 'b', 'c', 'd'], correct: i % 4 })) },
  'post /v1/spin': { key: '00000000-0000-4000-8000-0000000000b1' },
  'post /v1/trees/:id/prepared-share': { link: 'https://t.me/archajon_game?startapp=tree_00000000-0000-4000-8000-000000000000' },
  'post /v1/trees': { title: 'Archa', topic: 'friends', questions: Array.from({ length: 10 }, (_, i) => ({ questionId: i + 1, correct: i % 4 })) },
  'patch /v1/trees/:id': { title: 'New title' },
  'post /v1/trees/:id/guess': { answers: [0, 1, 2, 3, 0, 1, 2, 3, 0, 1], displayName: 'Friend' },
  'post /v1/guest/trees/:id/score': { answers: [0, 1, 2, 3, 0, 1, 2, 3, 0, 1] },
  'post /v1/me/guest-claim': { token: 'x'.repeat(59), displayName: 'Gost' },
  'post /v1/trees/:id/letters': { body: 'happy new year' },
  'post /internal/users/:id/letters': { op: 'status' },
  'post /v1/me/gifts/:id/reply': { text: 'Rahmat!' },
  'post /internal/users/:id/gifts/reply': { giftId: '00000000-0000-4000-8000-000000000001', text: 'Rahmat!' },
  'post /v1/reports': { targetKind: 'letter', targetId: '1', reason: 'abuse' },
  'post /v1/me/consents': { kind: 'terms', version: LEGAL_VERSION, granted: true },
  'put /v1/me/age': { band: '18plus' },
  'post /v1/jobs': { kind: 'poem', params: { prompt: 'about friends', language: 'uz' }, idempotencyKey: 'matrix-key-0001' },
  'post /v1/content-reports': { targetKind: 'question', questionId: 1, lang: 'en', reason: 'typo' },
  'post /v1/admin/moderation': { kind: 'warn', targetKind: 'user', targetId: '2', reason: 'testing reason' },
  'post /v1/admin/appeals/:id/decision': { accept: true },
  'post /v1/moderation/:id/appeal': { body: 'this decision was a mistake' },
  'post /v1/groups/:chatId/secrets': { body: 'a secret to keep' },
  'post /v1/groups/:chatId/secrets/:id/guess': { guessedUserId: 2 },
  'post /v1/link-letters': { body: 'Yangi yilingiz muborak bo\'lsin, do\'stim!', anonymous: false },
  'post /v1/compat/:id/answers': { position: 1, answer: 0 },
  'post /v1/invoices': { itemId: 'pack_5' },
  'post /v1/me/promo': { code: 'WELCOME2027' },
  'post /v1/me/daily/tasks/claim': { code: 'guess_1' },
  'post /v1/me/transfers': { toUserId: 3, amount: 5, key: 'transfer-key-1' },
  'post /v1/me/refund-requests': { chargeId: 'charge-1' },
  'post /internal/users/:id/language': { lang: 'ru' },
  'post /internal/users/:id/notifications': { on: false },
  'post /internal/users/:id/friend-mode': { mode: 'digest' },
  'post /internal/users/:id/source': { src: 'tg' },
  'post /internal/users/:id/card/unlock': { design: 'gold', lang: 'uz' },
  'post /internal/users/:id/card/unlock-points': { key: 'card-pts-0001' },
  'post /internal/users/:id/card/pack-invoice': { pack: 'video', lang: 'uz' },
  'post /internal/users/:id/card/selfie': { image: '/9j/' + 'A'.repeat(1400) },
  'post /internal/users/:id/card/portrait': { style: 'anime', ref: 'sf-2-11111111-2222-4333-8444-555555555555.jpg', language: 'uz', idempotencyKey: 'prt-key-0001' },
  'post /internal/users/:id/card/jobs': { kind: 'card_image', params: { name: 'Aziza', recipientKind: 'mother', language: 'uz', design: 'classic', style: 'script', wish: 'Onajon, yangi yil muborak!', mark: true }, idempotencyKey: 'matrix-card-0001' },
  'post /internal/users/:id/points/spend': { itemId: 'pro_30d', key: 'k0123456789' },
  'post /internal/users/:id/points/invoice': { packId: 'pack_5' },
  'post /internal/users/:id/points/transfer': { toUserId: 2, amount: 5, key: 'k0123456789' },
  'post /internal/users/:id/gifts': { amount: 5, key: 'k0123456789' },
  'post /v1/admin/actions': { name: 'users.search', input: { q: 'x' } },
  'post /internal/admin/actions': { actor: 1, name: 'users.search', input: { q: 'x' } },
  'post /internal/funnel': { userId: 2, name: 'start_pressed', props: { source: 'plain' } },
  'post /internal/groups/:chatId/members': { userId: 2, title: 'Friends', present: true },
};

export const sessionOps = OPS.filter((o) => o.auth === 'session' || o.auth === 'staff');
export const hmacOps = OPS.filter((o) => o.auth === 'hmac');
