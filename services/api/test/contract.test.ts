import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LEGAL_VERSION, parseKeyRing } from '@archajon/shared';
import { OPS } from '../src/openapi.ts';
import { CORRECT, FakeAvatars, call, guessBody, initDataFor, login, makeEnv, mkUser, reset, seedQuestions, type Env } from './helpers.ts';
import { internalCall, opKey, urlOf } from './matrix.ts';
import { FakeOidc, NONCE, REDIRECT, VERIFIER, goodClaims, oidcOverrides, signJwt } from './oidc-fixture.ts';

const media = mkdtempSync(join(tmpdir(), 'archajon-contract-media-'));
mkdirSync(join(media, 'exports'));
const ring = parseKeyRing(JSON.stringify({ current: 1, keys: { 1: randomBytes(32).toString('base64') } }));
let env: Env;
const oidc = new FakeOidc();
const avatars = new FakeAvatars();
beforeAll(async () => { env = await makeEnv({ MEDIA_DIR: media, GUEST_TOKEN_KEY: 'a'.repeat(44), ...oidcOverrides }, { secrets: { ring, pepper: 'p'.repeat(40) }, oidc, avatars, documents: { send: async () => 'sent' } }); });
afterAll(async () => { await env.close(); });

const seen = new Set<string>();
/** Calls one documented operation and checks status and body shape against the registry (src/openapi.ts), which is also the source of docs/api/openapi.json. */
async function hit(method: string, template: string, o: { token?: string; body?: unknown; path?: Record<string, string>; query?: string; status?: number; internal?: boolean } = {}) {
  const op = OPS.find((x) => opKey(x) === `${method} ${template}`);
  if (!op) throw new Error(`not documented: ${method} ${template}`);
  const url = urlOf(op, o.path) + (o.query ?? '');
  const r = o.internal ? await internalCall(env, method.toUpperCase(), url, o.body) : await call(env, method.toUpperCase(), url, { ...(o.token ? { token: o.token } : {}), ...(o.body !== undefined ? { body: o.body } : {}) });
  expect(r.status, `${method} ${template} -> ${r.text}`).toBe(o.status ?? op.status);
  if (op.response) {
    const parsed = op.response.parse(r.json);
    // zod strips unknown keys: if the answer had a field the registry does not describe, parsed differs from the answer
    expect(parsed, `${method} ${template}: the answer has fields that the response schema does not describe`).toEqual(r.json);
  }
  seen.add(opKey(op));
  return r;
}

describe('response contract', () => {
  it('every documented operation answers with a body that matches its response schema', async () => {
    await reset(env);
    await env.admin`delete from core.group_members`;
    await seedQuestions(env, 30);
    const owner = await mkUser(env, 1, 'Owner', 'samarqand'); const guest = await mkUser(env, 2, 'Guest', 'samarqand'); const p3 = await mkUser(env, 3, 'Third');
    const staff = await mkUser(env, 9, 'Mod');
    await env.admin`insert into core.admin_users(user_id, role) values (9, 'moderator')`;

    // platform, auth, profile
    const h = await hit('get', '/health');
    expect(h.json).toEqual({ ok: true, db: 'up' });
    const l = await call(env, 'POST', '/v1/auth', { body: { initData: initDataFor(env, { id: 4, first_name: 'Newbie' }) } });
    expect(l.status).toBe(200);
    seen.add('post /v1/auth');
    const { token: newbie } = { token: l.json.token as string };
    expect(OPS.find((x) => opKey(x) === 'post /v1/auth')!.response!.parse(l.json)).toEqual(l.json);
    oidc.token = signJwt(oidc.key, goodClaims(env.clock.ms, 9));
    await hit('post', '/v1/auth/oidc', { body: { code: 'code-1', codeVerifier: VERIFIER, redirectUri: REDIRECT, nonce: NONCE } });
    await hit('get', '/v1/me', { token: newbie });
    // idea 19: the daily spin (a free spin, then the same key again: no second spin)
    await hit('get', '/v1/spin', { token: guest });
    await hit('post', '/v1/spin', { token: guest, body: { key: '00000000-0000-4000-8000-0000000000c1' } });
    await hit('get', '/v1/stats', { token: newbie });
    await hit('get', '/v1/feed/recent', { token: newbie });
    await hit('put', '/v1/me', { token: guest, body: { region: 'samarqand' } });
    await hit('put', '/v1/me/draft-progress', { token: guest, body: { answered: 4 } });   // decision 56
    await hit('get', '/v1/questions', { token: guest, query: '?limit=3' });
    await hit('get', '/v1/me/consents', { token: guest });
    await hit('post', '/v1/me/consents', { token: guest, body: { kind: 'terms', version: LEGAL_VERSION, granted: true } });
    await hit('put', '/v1/me/age', { token: guest, body: { band: '18plus' } });
    const job = await hit('post', '/v1/jobs', { token: guest, body: { kind: 'poem', params: { prompt: 'about friends', language: 'uz' }, idempotencyKey: 'contract-key-001' } });
    await hit('get', '/v1/jobs/:id', { token: guest, path: { id: job.json.jobId } });
    await hit('get', '/v1/jobs', { token: guest });
    await hit('get', '/v1/jobs/availability', { token: guest });
    await hit('get', '/v1/me/notification-prefs', { token: guest });
    await hit('put', '/v1/me/notification-prefs', { token: guest, body: { friendAnswers: true } });
    env.ledger.entriesRows = [{ id: 5, delta: 5, balanceAfter: 5, reason: 'purchase_pack', chargeId: 'ch-1', createdAt: '2026-12-15T10:00:00.000Z' }];
    await hit('get', '/v1/me/transactions', { token: guest });
    env.ledger.paymentsRows = [{ id: 3, stars: 19, points: 5, requested: false, createdAt: '2026-12-15T10:00:00.000Z' }];
    await hit('get', '/v1/me/payments', { token: guest });
    await env.admin`update jobs.jobs set state = 'done', result = ${env.admin.json({ file: `out/${job.json.jobId}.png` })}, finished_at = now() where id = ${job.json.jobId}`;
    mkdirSync(join(media, 'out'), { recursive: true });
    writeFileSync(join(media, 'out', `${job.json.jobId}.png`), 'PNG');
    await hit('get', '/v1/jobs/:id/file', { token: guest, path: { id: job.json.jobId } });

    // tree, quiz, guess, boards
    const create = await hit('post', '/v1/trees', { token: owner, body: { title: 'Archa', topic: 'friends', questions: CORRECT.map((c, i) => ({ questionId: i + 1, correct: c })) } });
    const treeId = create.json.id as string;
    await hit('get', '/v1/trees/me', { token: owner });
    await hit('get', '/v1/me/trees', { token: owner });
    await hit('put', '/v1/me/current-tree', { token: owner, body: { treeId } });   // idea 43
    await hit('get', '/v1/trees/:id', { token: guest, path: { id: treeId } });
    await hit('patch', '/v1/trees/:id', { token: owner, path: { id: treeId }, body: { title: 'Archa 2027' } });
    await hit('get', '/v1/trees/:id/portrait', { token: owner, path: { id: treeId } });   // idea 20: the owner's portrait (not ready yet: under 3 answers)
    await hit('put', '/v1/trees/:id/visibility', { token: owner, path: { id: treeId }, body: { visibility: 'unlisted' } });
    await hit('get', '/v1/trees/:id/quiz', { token: guest, path: { id: treeId } });
    await hit('post', '/v1/trees/:id/guess', { token: guest, path: { id: treeId }, body: guessBody([...CORRECT], 'Guest') });
    // idea 31: browser play (no sign-up), then the claim by a connected person
    await hit('get', '/v1/guest/trees/:id', { path: { id: treeId } });
    const scored = await hit('post', '/v1/guest/trees/:id/score', { path: { id: treeId }, body: { answers: [...CORRECT] } });
    const claimer = await mkUser(env, 77, 'Gost');   // a person who has not answered this tree yet
    await hit('post', '/v1/me/guest-claim', { token: claimer, body: { token: scored.json.token, displayName: 'Gost' } });
    await hit('get', '/internal/guest-trees/:token', { internal: true, path: { token: scored.json.token } });   // the bot's owner-name lookup
    await hit('post', '/internal/find-number', { internal: true, body: { uid: 2, n: '100001' } });   // the bot's /raqam search
    await hit('put', '/internal/channel-trees/:chatId', { internal: true, path: { chatId: '-1001234567890' }, body: { ownerId: 1 } });   // idea 44: the bot links a channel to the admin's tree
    await hit('get', '/v1/me/friends-trees', { token: guest });
    const fn = await hit('put', '/v1/trees/:id/find-number', { token: owner, path: { id: treeId }, body: { on: true } });
    // idea 12: Telegram's savePreparedInlineMessage is answered by a stub (no network in tests); other URLs stay real
    const realFetch = globalThis.fetch;
    globalThis.fetch = ((u: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => (String(u).includes('savePreparedInlineMessage')
      ? Promise.resolve(new Response(JSON.stringify({ ok: true, result: { id: 'prepared-1', expiration_date: 1 } }), { headers: { 'content-type': 'application/json' } }))
      : realFetch(u, init))) as typeof fetch;
    try {
      await hit('post', '/v1/trees/:id/prepared-share', { token: owner, path: { id: treeId }, body: { link: `https://t.me/archajon_game?startapp=tree_${treeId}` } });
    } finally { globalThis.fetch = realFetch; }
    await hit('get', '/v1/trees/by-number/:id', { token: guest, path: { id: fn.json.findNumber as string } });
    await hit('put', '/v1/trees/:id/ornament', { token: guest, path: { id: treeId }, body: { slot: 1, branch: 1, color: '#e53935' } });
    await hit('delete', '/v1/trees/:id/ornament', { token: guest, path: { id: treeId } });
    await hit('get', '/v1/trees/:id/share-card/:kind', { token: guest, path: { id: treeId, kind: 'story' } });
    await hit('post', '/v1/trees/:id/share-card/:kind/shared', { token: guest, path: { id: treeId, kind: 'story' } });
    await hit('get', '/v1/trees/:id/ornaments', { token: guest, path: { id: treeId } });
    await hit('get', '/v1/me/experiments', { token: guest });
    for (const scope of ['day', 'region', 'friends']) await hit('get', '/v1/leaderboard', { token: guest, query: `?scope=${scope}` });
    for (const category of ['points', 'gifts', 'region', 'friends']) for (const period of ['today', 'week', 'all']) await hit('get', '/v1/leaderboard', { token: guest, query: `?category=${category}&period=${period}` });
    await hit('get', '/v1/leaderboard', { token: guest, query: '?category=region&period=all&region=samarqand' });
    await hit('get', '/v1/leaderboard/places', { token: guest });

    // letters
    const w1 = await hit('post', '/v1/trees/:id/letters', { token: guest, path: { id: treeId }, body: { body: 'first wish' } });
    const w2 = await hit('post', '/v1/trees/:id/letters', { token: guest, path: { id: treeId }, body: { body: 'second wish' } });
    await hit('get', '/v1/trees/me/letters', { token: owner });
    await hit('post', '/v1/letters/:id/unlock', { token: owner, path: { id: String(w1.json.id) } });
    await env.admin`update core.letters set opens_at = now() - interval '1 day' where id = ${w2.json.id}`;
    const opened = await hit('get', '/v1/trees/me/letters', { token: owner });
    expect(opened.json.letters.some((x: { opened: boolean }) => x.opened)).toBe(true);

    // delete and restore
    const guessId = (await env.admin`select id from core.guesses where guesser_id = 2`)[0]!.id as number;
    await hit('get', '/v1/trees/:treeId/avatars/:guessId', { token: guest, path: { treeId, guessId: String(guessId) } });
    await hit('delete', '/v1/guesses/:id', { token: guest, path: { id: String(guessId) } });
    await hit('post', '/v1/guesses/:id/restore', { token: guest, path: { id: String(guessId) } });
    // ARCHA.63: the chat's letters
    await hit('get', '/v1/letters/status', { token: owner });
    await hit('get', '/v1/letters/targets', { token: owner });
    await hit('get', '/v1/letters/sent', { token: guest });
    await hit('post', '/v1/trees/:id/letters', { token: owner, path: { id: treeId }, body: { body: 'to me, a year on', self: true } });
    const w3 = await hit('post', '/v1/trees/:id/letters', { token: guest, path: { id: treeId }, body: { body: 'third wish' } });
    await hit('post', '/v1/letters/:id/unlock-invoice', { token: owner, path: { id: String(w3.json.id) }, status: 201 });
    await hit('post', '/v1/letters/unlock-all-invoice', { token: owner, status: 201 });
    await hit('post', '/v1/letters/:id/block', { token: owner, path: { id: String(w3.json.id) } });
    await hit('delete', '/v1/letters/:id/block', { token: owner, path: { id: String(w3.json.id) } });
    await hit('post', '/internal/users/:id/letters', { internal: true, path: { id: '1' }, body: { op: 'status' } });
    await hit('delete', '/v1/letters/:id', { token: guest, path: { id: String(w3.json.id) } });
    await hit('post', '/v1/letters/:id/restore', { token: guest, path: { id: String(w3.json.id) } });
    await hit('post', '/v1/letters/unlock-all', { token: owner });

    // decision 53: the answer to a gift (one in the app, one through the bot)
    const gifts = [randomUUID(), randomUUID()];
    for (const g of gifts) await env.admin`select core.record_gift(${g}::uuid, ${treeId}::uuid, 3, 'candy', 15)`;
    await hit('get', '/v1/me/gifts', { token: owner });
    await hit('post', '/v1/me/gifts/:id/reply', { token: owner, path: { id: gifts[0]! }, body: { text: 'Rahmat!' } });
    await hit('post', '/internal/users/:id/gifts/reply', { internal: true, path: { id: '1' }, body: { giftId: gifts[1], text: 'Rahmat, juda yoqdi!' } });

    // Qurilmalar: a sign-in with its own session row lists itself and ends the others
    const sessUser = await login(env, { id: 77, first_name: 'Sessions' });
    await hit('get', '/v1/me/sessions', { token: sessUser.token });
    await hit('post', '/v1/me/sessions/revoke-others', { token: sessUser.token });

    // Qorbobo (Secret Santa): a room by link, joined by a second and a third person, wishes, exclusions, the draw, and the bot's group room
    const third = await mkUser(env, 3, 'Third');
    const room = await hit('post', '/v1/santa/rooms', { token: owner, body: { title: 'Oila' }, status: 201 });
    const roomId = String(room.json.id);
    const code = String(room.json.inviteCode);
    await hit('get', '/v1/santa/rooms', { token: owner });
    await hit('post', '/v1/santa/rooms/join', { token: guest, body: { code } });
    await hit('post', '/v1/santa/rooms/join', { token: third, body: { code } });
    const fourth = await mkUser(env, 4, 'Fourth');
    await hit('post', '/v1/santa/rooms/join', { token: fourth, body: { code } });
    await hit('post', '/v1/santa/rooms/:id/leave', { token: fourth, path: { id: roomId } });
    await hit('get', '/v1/santa/rooms/:id', { token: guest, path: { id: roomId } });
    await hit('put', '/v1/santa/rooms/:id/wish', { token: guest, path: { id: roomId }, body: { wish: 'Kitob' } });
    await hit('put', '/v1/santa/rooms/:id/wish', { token: owner, path: { id: roomId }, body: { wish: 'Sharf' } });
    await hit('put', '/v1/santa/rooms/:id/wish', { token: third, path: { id: roomId }, body: { wish: 'Sham' } });
    // three people: any exclusion makes the draw impossible (every pair is next to each other in a 3-cycle), so the scenario sends none
    await hit('put', '/v1/santa/rooms/:id/exclusions', { token: owner, path: { id: roomId }, body: { pairs: [] } });
    await hit('post', '/v1/santa/rooms/:id/draw', { token: owner, path: { id: roomId } });
    await env.admin`insert into core.groups (chat_id, title) values (-9000000000900, 'Qorbobo guruhi') on conflict do nothing`;
    await hit('post', '/internal/santa/group-rooms', { internal: true, body: { chatId: -9000000000900, organizerId: 1 } });

    // reports and moderation
    await hit('post', '/v1/reports', { token: owner, body: { targetKind: 'letter', targetId: String(w1.json.id), reason: 'abuse', details: 'rude' } });
    await hit('post', '/v1/content-reports', { token: owner, body: { targetKind: 'question', questionId: 1, lang: 'en', reason: 'typo', comment: 'a typo' } });
    await hit('get', '/v1/admin/reports', { token: staff });
    const act = await hit('post', '/v1/admin/moderation', { token: staff, body: { kind: 'remove', targetKind: 'letter', targetId: String(w1.json.id), reason: 'insult in a letter' } });
    await hit('get', '/v1/me/moderation', { token: guest });
    const ap = await hit('post', '/v1/moderation/:id/appeal', { token: guest, path: { id: String(act.json.id) }, body: { body: 'it was a joke between friends' } });
    await hit('get', '/v1/admin/appeals', { token: staff });
    await hit('post', '/v1/admin/appeals/:id/decision', { token: staff, path: { id: String(ap.json.id) }, body: { accept: false, note: 'stays removed' } });

    // account: deletion, export (the file is written by the worker in production)
    await hit('post', '/v1/me/deletion', { token: newbie });
    await hit('get', '/v1/me/deletion', { token: newbie });
    await hit('delete', '/v1/me/deletion', { token: newbie });
    await hit('get', '/v1/me/deletion', { token: owner });   // the "none" variant
    const ex = await hit('post', '/v1/me/export', { token: guest });
    await hit('get', '/v1/me/export', { token: guest });
    await env.admin`update core.data_exports set status = 'ready', ready_at = now(), expires_at = now() + interval '6 days', asset_path = ${`exports/${ex.json.id}.json`}, bytes = 2 where id = ${ex.json.id}`;
    writeFileSync(join(media, 'exports', `${ex.json.id}.json`), '{}');
    await hit('get', '/v1/me/export/:id/download', { token: guest, path: { id: ex.json.id } });
    await hit('post', '/v1/me/export/:id/send', { token: guest, path: { id: ex.json.id } });
    await hit('post', '/v1/link-letters', { token: guest, body: { body: 'Yangi yilingiz muborak bo\'lsin, do\'stim!', anonymous: true } });
    await hit('get', '/v1/link-letters', { token: guest });
    await hit('post', '/v1/link-letters/:id/reminder', { token: guest, path: { id: '1' }, status: 404 });
    const cpPartner = await mkUser(env, 9_000_000_200_001, 'Compat partner');
    const cp = await hit('post', '/v1/compat', { token: guest });
    await hit('get', '/v1/compat', { token: guest });
    await hit('get', '/v1/compat/:id', { token: guest, path: { id: cp.json.id } });
    await hit('post', '/v1/compat/:id/join', { token: cpPartner, path: { id: cp.json.id } });
    await hit('post', '/v1/compat/:id/answers', { token: guest, path: { id: cp.json.id }, body: { position: 1, answer: 0 } });

    // bot -> api, then the group secrets that depend on it
    await hit('post', '/internal/groups/:chatId/members', { internal: true, path: { chatId: '-1001' }, body: { userId: 2, title: 'Friends', present: true } });
    await hit('get', '/internal/maintenance', { internal: true });
    await hit('get', '/internal/users/:id/tree', { internal: true, path: { id: '1' } });
    await hit('get', '/internal/trees/:id', { internal: true, path: { id: treeId } });
    await hit('get', '/v1/admin/actions', { token: staff });
    await hit('post', '/v1/admin/actions', { token: staff, body: { name: 'users.search', input: { q: '1' } } });
    await mkUser(env, 8, 'Boss');
    await env.admin`insert into core.admin_users(user_id, role) values (8, 'owner')`;
    await hit('post', '/internal/admin/actions', { internal: true, body: { actor: 8, name: 'users.search', input: { q: '1' } } });
    await hit('get', '/internal/users/:id/status', { internal: true, path: { id: '2' } });
    await hit('get', '/internal/stats/players', { internal: true });
    await hit('get', '/internal/users/:id/points', { internal: true, path: { id: '2' } });
    await hit('post', '/internal/users/:id/points/spend', { internal: true, path: { id: '2' }, body: { itemId: 'pro_30d', key: 'k0123456789' } });
    await hit('post', '/internal/users/:id/points/invoice', { internal: true, path: { id: '2' }, body: { packId: 'pack_5' } });
    await hit('post', '/internal/users/:id/points/transfer', { internal: true, path: { id: '2' }, body: { toUserId: 1, amount: 5, key: 'k0123456789' } });
    await hit('post', '/internal/users/:id/gifts', { internal: true, path: { id: '2' }, body: { amount: 5, key: 'k0123456789' } });
    await hit('post', '/internal/users/:id/gifts/:code/claim', { internal: true, path: { id: '2', code: 'AbCdEf123456' }, body: {} });
    await hit('get', '/internal/gifts/:code', { internal: true, path: { code: 'AbCdEf123456' } });
    await hit('get', '/internal/users/:id/marathon', { internal: true, path: { id: '2' }, query: '?kind=guesses' });
    await hit('post', '/internal/group-game/questions', { internal: true, body: { lang: 'uz', userIds: [2, 3] } });
    await hit('post', '/internal/group-game/reward', { internal: true, body: { gameId: '0b6f1c1e-3f0e-4c58-9a57-2a0d7c1e9f10', userId: 2, place: 1 } });
    await hit('post', '/internal/users/:id/language', { internal: true, path: { id: '2' }, body: { lang: 'ru' } });
    await hit('post', '/internal/users/:id/notifications', { internal: true, path: { id: '2' }, body: { on: false } });
    await hit('post', '/internal/users/:id/friend-mode', { internal: true, path: { id: '2' }, body: { mode: 'digest' } });
    await hit('post', '/internal/users/:id/source', { internal: true, path: { id: '2' }, body: { src: 'tg' } });
    // ARCHA.61: the chat card (a job that is made, shown and its file fetched)
    await hit('get', '/internal/users/:id/card', { internal: true, path: { id: '2' } });
    await hit('post', '/internal/users/:id/card/unlock', { internal: true, path: { id: '2' }, body: { design: 'gold', lang: 'uz' } });
    const selfie = await hit('post', '/internal/users/:id/card/selfie', { internal: true, path: { id: '2' }, body: { image: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(2000, 1)]).toString('base64') } });
    await hit('post', '/internal/users/:id/card/portrait', { internal: true, path: { id: '2' }, body: { style: 'anime', ref: selfie.json.ref, language: 'uz', idempotencyKey: 'prt-key-0002' } });
    await hit('post', '/internal/users/:id/card/pack-invoice', { internal: true, path: { id: '2' }, body: { pack: 'video', lang: 'uz' } });
    await hit('post', '/internal/users/:id/card/unlock-points', { internal: true, path: { id: '2' }, body: { key: 'card-pts-0001' } });
    const cardJob = await hit('post', '/internal/users/:id/card/jobs', { internal: true, path: { id: '2' }, body: { kind: 'card_image', params: { name: 'Aziza', recipientKind: 'mother', language: 'uz', design: 'classic', style: 'script', wish: 'Onajon, yangi yil muborak!', mark: true }, idempotencyKey: 'contract-card-0001' } });
    await hit('get', '/internal/users/:id/card/jobs/:jobId', { internal: true, path: { id: '2', jobId: cardJob.json.jobId } });
    mkdirSync(join(media, 'out'), { recursive: true });
    writeFileSync(join(media, 'out', `${cardJob.json.jobId}.png`), 'PNG');
    await env.admin`update jobs.jobs set state = 'done', result = ${env.admin.json({ file: `out/${cardJob.json.jobId}.png` })} where id = ${cardJob.json.jobId}`;
    await hit('get', '/internal/users/:id/card/jobs/:jobId/file', { internal: true, path: { id: '2', jobId: cardJob.json.jobId } });
    await hit('post', '/internal/funnel', { internal: true, body: { userId: 2, name: 'start_pressed', props: { source: 'plain' } } });
    await hit('post', '/v1/groups/:chatId/secrets', { token: guest, path: { chatId: '-1001' }, body: { body: 'a secret to keep' } });
    await hit('get', '/v1/groups/:chatId/secrets', { token: guest, path: { chatId: '-1001' } });
    await hit('get', '/v1/groups/:chatId/members', { token: guest, path: { chatId: '-1001' } });
    const kbGuesser = await mkUser(env, 9_000_000_400_001, 'Guesser');
    await internalCall(env, 'POST', '/internal/groups/-1001/members', { userId: 9_000_000_400_001, title: 'Friends', present: true });
    const kbSecret = await hit('post', '/v1/groups/:chatId/secrets', { token: guest, path: { chatId: '-1001' }, body: { body: 'one more secret to guess' } });
    await hit('post', '/v1/groups/:chatId/secrets/:id/guess', { token: kbGuesser, path: { chatId: '-1001', id: kbSecret.json.id }, body: { guessedUserId: 2 } });

    // money (the ledger is a fake here; its own tests live in services/ledger)
    await hit('post', '/v1/invoices', { token: guest, body: { itemId: 'pack_5' } });
    // tree workshop looks (owner decisions 30, 31)
    await hit('get', '/v1/looks', { token: guest });
    await hit('get', '/v1/social-proof', { token: guest });
    await hit('put', '/v1/me/look', { token: guest, body: { theme: 'glass' } });
    await hit('post', '/v1/looks/invoice', { token: guest, body: { item: 'look_theme_aurora' }, status: 201 });
    await hit('post', '/v1/looks/buy-with-points', { token: guest, body: { item: 'look_theme_aurora' } });
    await hit('get', '/v1/me/balance', { token: guest });
    await hit('get', '/v1/me/entitlements', { token: guest });
    await hit('post', '/v1/me/promo', { token: guest, body: { code: 'WELCOME2027' } });
    await hit('post', '/v1/me/transfers', { token: guest, body: { toUserId: 3, amount: 5, key: 'transfer-key-1' } });
    await hit('post', '/v1/me/refund-requests', { token: guest, body: { chargeId: 'charge-1', reason: 'changed my mind' } });
    await hit('delete', '/v1/me/subscription', { token: guest });

    // retention (ARCHA.51c): the owner has a tree; zero targets make today's tasks claimable without building a whole social fixture
    await hit('get', '/v1/me/daily', { token: owner });
    await env.admin`insert into core.app_config(key, value) values ('retention.daily', ${env.admin.json({ enabled: true, gift: { points: 1, milestones: { 3: 1 }, cycle_days: 30, require_tree: true }, tasks: { points: 1, targets: { guess_1: 0, guess_3: 0, friend_guessed: 0, friends_guessed_3: 0, wish_1: 0, high_score: 0 } } } as never)})
                    on conflict (key, scope, scope_value) do update set value = excluded.value`;
    await hit('post', '/v1/me/daily/gift', { token: owner });
    const dailyNow = await call(env, 'GET', '/v1/me/daily', { token: owner });
    await hit('post', '/v1/me/daily/tasks/claim', { token: owner, body: { code: dailyNow.json.tasks[0].code } });
    await hit('get', '/v1/me/referrals', { token: owner });
    // notifications centre (owner decision 20): friends have guessed and written by now, so the feed has events, a waiting task and news
    await env.admin`insert into core.app_news(title, link) values (${env.admin.json({ uz: 'Yangilik' })}, '/store')`;
    await hit('get', '/v1/me/notifications', { token: owner });
    await hit('post', '/v1/me/notifications/read', { token: owner });
    const oneItem = (await call(env, 'GET', '/v1/me/notifications', { token: owner })).json.items[0].id;
    await hit('post', '/v1/me/notifications/:id/read', { token: owner, path: { id: oneItem } });

    // B3 social graph (owner=1, guest=2, third=3): requests, friends, blocks, invite links, team roles
    await hit('post', '/v1/me/friend-requests', { token: owner, body: { userId: 2 } });
    await hit('post', '/v1/me/friend-requests/:userId/accept', { token: guest, path: { userId: '1' } });
    await hit('get', '/v1/me/friends', { token: owner });
    await hit('post', '/v1/me/friend-requests', { token: owner, body: { userId: 3 } });
    await hit('post', '/v1/me/friend-requests/:userId/decline', { token: p3, path: { userId: '1' } });
    await hit('post', '/v1/me/friend-requests', { token: guest, body: { userId: 3 } });
    await hit('delete', '/v1/me/friend-requests/:userId', { token: guest, path: { userId: '3' } });
    await hit('post', '/v1/me/blocks', { token: owner, body: { userId: 3 } });
    await hit('get', '/v1/me/blocks', { token: owner });
    await hit('delete', '/v1/me/blocks/:userId', { token: owner, path: { userId: '3' } });
    await hit('delete', '/v1/me/friends/:userId', { token: owner, path: { userId: '2' } });
    const linkA = await hit('post', '/v1/me/invite-links', { token: owner, body: { source: 'story' } });
    const linkB = await hit('post', '/v1/me/invite-links', { token: owner, body: { source: 'qr', expiresInDays: 7 } });
    await hit('get', '/v1/me/invite-links', { token: owner });
    await hit('get', '/v1/invite', { token: guest, query: `?code=${linkA.json.code}` });
    await hit('post', '/v1/invite/accept', { token: guest, body: { code: linkA.json.code } });
    await hit('post', '/v1/me/invite-links/revoke', { token: owner, body: { code: linkB.json.code } });
    const team = await hit('post', '/v1/teams', { token: owner, body: { title: 'Sinf' } });
    const teamPath = { id: team.json.id };
    await hit('get', '/v1/me/teams', { token: owner });
    await hit('get', '/v1/teams/:id', { token: owner, path: teamPath });
    const tinv = await hit('post', '/v1/teams/:id/invites', { token: owner, path: teamPath, body: {} });
    await hit('get', '/v1/teams/:id/invites', { token: owner, path: teamPath });
    await hit('post', '/v1/team-invites/join', { token: guest, body: { code: tinv.json.code } });
    await hit('patch', '/v1/teams/:id/members/:userId', { token: owner, path: { ...teamPath, userId: '2' }, body: { role: 'admin' } });
    await hit('post', '/v1/team-invites/join', { token: p3, body: { code: tinv.json.code } });
    await hit('delete', '/v1/teams/:id/members/:userId', { token: owner, path: { ...teamPath, userId: '3' } });
    await hit('get', '/v1/teams/:id/leaderboard', { token: owner, path: teamPath });
    await hit('post', '/v1/teams/:id/leave', { token: guest, path: teamPath });
    await hit('delete', '/v1/teams/:id', { token: owner, path: teamPath });

    // last: the tree itself
    await hit('delete', '/v1/trees/:id', { token: owner, path: { id: treeId } });
    await hit('post', '/v1/trees/:id/restore', { token: owner, path: { id: treeId } });
    // idea 49: three friends answer the tree; the owner's rounds, the switch, and a second round (new questions) once they did
    for (let i = 0; i < 3; i++) await call(env, 'POST', `/v1/trees/${treeId}/guess`, { token: await mkUser(env, 300 + i, 'Round' + i), body: guessBody(CORRECT) });
    await hit('get', '/v1/trees/:id/rounds', { token: owner, path: { id: treeId } });
    await hit('put', '/v1/trees/:id/round', { token: owner, path: { id: treeId }, body: { round: 1 } });
    await hit('post', '/v1/trees/:id/rounds', { token: owner, path: { id: treeId }, body: { questions: Array.from({ length: 10 }, (_, i) => ({ body: 'Savol contract ' + (i + 1) + ' qanday?', options: ['a', 'b', 'c', 'd'], correct: i % 4 })) }, status: 201 });
  });

  it('every documented operation was exercised by the contract scenario', () => {
    expect(OPS.map(opKey).filter((k) => !seen.has(k))).toEqual([]);
  });
});
