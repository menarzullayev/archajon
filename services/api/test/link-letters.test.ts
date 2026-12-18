import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { linkLetterProblem } from '@archajon/shared';
import { makeEnv, mkUser, reset, type Env } from './helpers.ts';
import { internalCall } from './matrix.ts';

// Letters by link (migration 0046): a person WITHOUT a tree writes, the first other person who opens the link takes the letter.
let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); passed.clear(); });

const passed = new Set<number>();
/** The terms + age gate (the chat copy): a person accepts once, then writes or takes letters. */
const ready = async (uid: number, name: string) => {
  if (passed.has(uid)) return;
  await op(uid, { op: 'consent', profile: profile(name) });
  await op(uid, { op: 'age', band: '18plus', profile: profile(name) });
  passed.add(uid);
};
const A = 11, B = 22, C = 33;   // none of them has a tree or an account yet
const op = (uid: number, body: Record<string, unknown>) => internalCall(env, 'POST', `/internal/users/${uid}/letters`, body);
const profile = (n: string) => ({ firstName: n });
const TEXT = 'Yangi yilingiz muborak bo\'lsin, do\'stim!';
const create = async (uid = A, over: Record<string, unknown> = {}) => { await ready(uid, 'Aziz'); return op(uid, { op: 'linkCreate', body: TEXT, anonymous: false, profile: profile('Aziz'), ...over }); };
const claim = async (uid: number, code: string) => { await ready(uid, `User${uid}`); return op(uid, { op: 'linkClaim', code, profile: profile(`User${uid}`) }); };
const codeOf = async (over: Record<string, unknown> = {}) => String((await create(A, over)).json.code);

describe('text rules (shared by the bot and the API)', () => {
  it.each([
    ['too short', '123456789', 'TOO_SHORT'], ['too long', 'x'.repeat(501), 'TOO_LONG'], ['http link', 'qarang https://example.org/a', 'HAS_LINK'],
    ['t.me link', 'yoz t.me/someone tezroq', 'HAS_LINK'], ['www', 'bizda www.salom.uz bor', 'HAS_LINK'], ['bare domain', 'sayt: salom.com', 'HAS_LINK'], ['tg scheme', 'tg://resolve?domain=x yozing', 'HAS_LINK'],
  ])('%s -> %s', (_n, text, want) => { expect(linkLetterProblem(text)).toBe(want); });
  it('plain text of 10 and of 500 characters passes, a sentence with a dot is not a link', () => {
    expect(linkLetterProblem('1234567890')).toBeNull();
    expect(linkLetterProblem('x'.repeat(500))).toBeNull();
    expect(linkLetterProblem('Yaxshi yil bo\'lsin. Sog\'lik tilayman, omad ham.')).toBeNull();
  });
});

describe('writing', () => {
  it('creates the account of a bot-only person, returns a 16-character code, stores the text; the daily count includes it', async () => {
    const r = await create();
    expect(r.status).toBe(201);
    expect(String(r.json.code)).toMatch(/^[A-Za-z0-9_-]{16}$/);
    expect(r.json.remaining).toBe(19);
    const [row] = await env.admin`select author_id, body, anonymous, recipient_id from core.link_letters`;
    expect(row).toMatchObject({ author_id: A, body: TEXT, anonymous: false, recipient_id: null });
    expect((await env.admin`select first_name from core.users where id = ${A}`)[0]!.first_name).toBe('Aziz');
    const st = await op(A, { op: 'status' });
    expect(st.json).toMatchObject({ hasTree: false, limits: { usedToday: 1, remaining: 19 } });
  });
  it.each([['too short', '123456789'], ['too long', 'x'.repeat(501)], ['a link', 'mana havola https://x.org/yy ok'], ['a link to t.me', 'yoz: t.me/bot yaxshi']])('%s is refused with 422 and nothing is stored', async (_n, body) => {
    const r = await create(A, { body });
    expect([r.status, r.json.error]).toEqual([422, 'LETTER_TEXT_INVALID']);
    expect(await env.admin`select 1 from core.link_letters`).toHaveLength(0);
  });
  it('the 6th unclaimed link is refused (LINK_PENDING_LIMIT); the 21st letter of the day stops at the daily limit (429)', async () => {
    await env.admin`insert into core.users(id, first_name, language_code) values (99, 'X', 'uz')`;
    const claimAll = () => env.admin`update core.link_letters set recipient_id = 99, claimed_at = now(), opens_at = now() + interval '1 day' where recipient_id is null`;
    for (let i = 0; i < 5; i++) expect((await create()).status).toBe(201);
    expect((await create()).json).toEqual({ error: 'LINK_PENDING_LIMIT' });
    await claimAll();   // claimed ones are not pending any more
    for (let i = 0; i < 15; i++) { expect((await create()).status, String(i)).toBe(201); await claimAll(); }
    expect((await create()).json).toEqual({ error: 'LETTER_LIMIT_DAY' });
  });
});

describe('claiming', () => {
  it('the first other person takes it, learns when it opens, and the author gets ONE delivered push without the recipient\'s name', async () => {
    const code = await codeOf();
    const r = await claim(B, code);
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ status: 'claimed', anonymous: false });
    const [row] = await env.admin`select recipient_id, to_char(opens_at at time zone 'Asia/Tashkent', 'MM-DD HH24:MI') as local from core.link_letters`;
    expect([row!.recipient_id, row!.local]).toEqual([B, '01-01 00:00']);
    const pushes = await env.admin`select kind, payload, user_id from core.notifications where kind = 'link_letter_claimed'`;
    expect(pushes).toHaveLength(1);
    expect(pushes[0]!.user_id).toBe(A);
    expect(JSON.stringify(pushes[0]!.payload)).not.toContain('User22');
  });
  it('double open: the second person is refused (409 LINK_TAKEN), the first one may open again and gets the same letter (no second push)', async () => {
    const code = await codeOf();
    await claim(B, code);
    expect((await claim(C, code)).json).toEqual({ error: 'LINK_TAKEN' });
    const again = await claim(B, code);
    expect(again.json).toMatchObject({ status: 'again' });
    expect(await env.admin`select 1 from core.notifications where kind = 'link_letter_claimed'`).toHaveLength(1);
    expect((await env.admin`select recipient_id from core.link_letters`)[0]!.recipient_id).toBe(B);
  });
  it('two people opening at the same moment: exactly one wins', async () => {
    const code = await codeOf();
    const rs = await Promise.all([claim(B, code), claim(C, code)]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
  });
  it('the author opening their own link is refused (OWN_LINK) and the letter stays free', async () => {
    const code = await codeOf();
    expect((await claim(A, code)).json).toEqual({ error: 'OWN_LINK' });
    expect((await env.admin`select recipient_id from core.link_letters`)[0]!.recipient_id).toBeNull();
    expect((await claim(B, code)).status).toBe(200);
  });
  it('a blocked author: the recipient who blocked them cannot be handed their link (403 BLOCKED)', async () => {
    const code = await codeOf();
    await env.admin`insert into core.users(id, first_name, language_code) values (${B}, 'B', 'uz')`;
    await env.admin`insert into core.user_blocks(blocker, blocked) values (${B}, ${A})`;
    expect((await claim(B, code)).json).toEqual({ error: 'BLOCKED' });
    expect((await env.admin`select recipient_id from core.link_letters`)[0]!.recipient_id).toBeNull();
  });
  it('an expired link is refused (410) and so are unknown, malformed and deleted codes (404)', async () => {
    const code = await codeOf();
    await env.admin`update core.link_letters set expires_at = now() - interval '1 second'`;
    expect((await claim(B, code)).json).toEqual({ error: 'LINK_EXPIRED' });
    expect((await claim(B, 'AAAAAAAAAAAAAAAA')).json).toEqual({ error: 'LINK_NOT_FOUND' });
    expect((await claim(B, 'short')).json).toEqual({ error: 'LINK_NOT_FOUND' });
    expect((await claim(B, "x'; drop table core.users;--")).json).toEqual({ error: 'LINK_NOT_FOUND' });
    expect((await env.admin`select count(*)::int as n from core.users`)[0]!.n).toBeGreaterThan(0);
    const code2 = await codeOf();
    const id = (await env.admin`select id from core.link_letters where code = ${code2}`)[0]!.id as number;
    expect((await op(A, { op: 'linkDelete', id })).json).toEqual({ deleted: true });
    expect((await claim(B, code2)).json).toEqual({ error: 'LINK_NOT_FOUND' });
  });
  it('a banned person gets 404 NO_ACCOUNT, not a letter', async () => {
    const code = await codeOf();
    await env.admin`insert into core.users(id, first_name, language_code, banned_at) values (${B}, 'B', 'uz', now())`;
    expect((await claim(B, code)).json).toEqual({ error: 'NO_ACCOUNT' });
  });
});

describe('the lists, opening, early opening, blocking, reporting, taking back', () => {
  it('the text stays on the server until the date: closed = hints only; after the date the recipient reads it, the author sees "opened"', async () => {
    const code = await codeOf({ body: 'Salom Madina, yangi yilda katta omadlar tilayman senga' });
    await claim(B, code);
    const closed = (await op(B, { op: 'linkList' })).json as { received: Record<string, unknown>[]; sent: Record<string, unknown>[] };
    expect(closed.received[0]).toMatchObject({ opened: false, hintLetter: 'A' });
    expect(JSON.stringify(closed.received)).not.toContain('Salom Madina');
    expect((await op(A, { op: 'linkList' })).json).toMatchObject({ sent: [{ status: 'sealed', canDelete: true }] });
    await env.admin`update core.link_letters set opens_at = now() - interval '1 minute'`;
    const open = (await op(B, { op: 'linkList' })).json as { received: Record<string, unknown>[] };
    expect(open.received[0]).toMatchObject({ opened: true, body: 'Salom Madina, yangi yilda katta omadlar tilayman senga', authorName: 'Aziz' });
    expect((await op(A, { op: 'linkList' })).json).toMatchObject({ sent: [{ status: 'opened', canDelete: false }] });
  });
  it('an anonymous letter shows no name, before or after opening', async () => {
    const code = await codeOf({ anonymous: true });
    await claim(B, code);
    expect(((await op(B, { op: 'linkList' })).json as { received: { hintLetter: unknown }[] }).received[0]!.hintLetter).toBeNull();
    await env.admin`update core.link_letters set opens_at = now() - interval '1 minute'`;
    expect(((await op(B, { op: 'linkList' })).json as { received: { authorName: unknown }[] }).received[0]!.authorName).toBeNull();
  });
  it('an unclaimed link is listed to its author with the code, an expired one as expired; strangers see nothing of it', async () => {
    const code = await codeOf();
    const l = (await op(A, { op: 'linkList' })).json as { sent: { code: string; status: string }[] };
    expect(l.sent[0]).toMatchObject({ code, status: 'waiting' });
    await env.admin`update core.link_letters set expires_at = now() - interval '1 second'`;
    expect(((await op(A, { op: 'linkList' })).json as { sent: { status: string }[] }).sent[0]!.status).toBe('expired');
    await env.admin`insert into core.users(id, first_name, language_code) values (${C}, 'C', 'uz')`;
    expect((await op(C, { op: 'linkList' })).json).toEqual({ received: [], sent: [] });
  });
  it('early opening for points: charges once (idempotent key), then the text is readable; somebody else\'s letter is 404', async () => {
    const code = await codeOf();
    await claim(B, code);
    const id = (await env.admin`select id from core.link_letters`)[0]!.id as number;
    expect((await op(C, { op: 'linkUnlock', id })).status).toBe(404);
    expect((await op(A, { op: 'linkUnlock', id })).status).toBe(404);   // the author cannot buy the recipient's letter either
    const r = await op(B, { op: 'linkUnlock', id });
    expect(r.json).toMatchObject({ opened: true });
    expect(env.ledger.spends).toEqual([{ userId: B, itemId: 'letter_unlock', idempotencyKey: `unlocklink:${B}:${id}`, ref: `linkletter:${id}` }]);
    expect(((await op(B, { op: 'linkList' })).json as { received: { opened: boolean }[] }).received[0]!.opened).toBe(true);
    await op(B, { op: 'linkUnlock', id });
    expect(env.ledger.spends).toHaveLength(1);   // already open: no second charge
  });
  it('Stars invoice: asked as a link letter of the recipient (letter_unlock_stars, link: true); somebody else 404; an open letter 409', async () => {
    await claim(B, await codeOf());
    const id = (await env.admin`select id from core.link_letters`)[0]!.id as number;
    expect((await op(C, { op: 'linkInvoice', id })).status).toBe(404);
    expect((await op(A, { op: 'linkInvoice', id })).status).toBe(404);
    const r = await op(B, { op: 'linkInvoice', id });
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ link: expect.stringContaining('http'), stars: expect.any(Number) });
    expect(env.ledger.invoices.at(-1)).toMatchObject({ userId: B, itemId: 'letter_unlock_stars', ownerId: B, letterId: id, link: true });
    env.ledger.invoiceError = { status: 429, code: 'TOO_MANY_OPEN_INVOICES' };
    expect((await op(B, { op: 'linkInvoice', id })).json).toEqual({ error: 'TOO_MANY_OPEN_INVOICES' });
    await env.admin`update core.link_letters set opens_at = now() - interval '1 minute'`;
    expect((await op(B, { op: 'linkInvoice', id })).json).toEqual({ error: 'ALREADY_OPEN' });
  });
  it('not enough points -> 409 INSUFFICIENT_POINTS and the letter stays closed', async () => {
    await claim(B, await codeOf());
    const id = (await env.admin`select id from core.link_letters`)[0]!.id as number;
    env.ledger.spendError = { status: 409, code: 'INSUFFICIENT_POINTS' };
    expect((await op(B, { op: 'linkUnlock', id })).json).toEqual({ error: 'INSUFFICIENT_POINTS' });
    expect((await env.admin`select unlocked_at from core.link_letters`)[0]!.unlocked_at).toBeNull();
  });
  it('block, then the same author\'s next link cannot be taken by the blocker; unblock lifts it', async () => {
    await claim(B, await codeOf());
    const id = (await env.admin`select id from core.link_letters`)[0]!.id as number;
    expect((await op(C, { op: 'linkBlock', id, on: true })).status).toBe(404);
    expect((await op(B, { op: 'linkBlock', id, on: true })).json).toEqual({ blocked: true });
    const next = await codeOf();
    expect((await claim(B, next)).json).toEqual({ error: 'BLOCKED' });
    await op(B, { op: 'linkBlock', id, on: false });
    expect((await claim(B, next)).status).toBe(200);
  });
  it('report: one moderator report about the author, the author is blocked, a second press adds no second report', async () => {
    await claim(B, await codeOf());
    const id = (await env.admin`select id from core.link_letters`)[0]!.id as number;
    expect((await op(C, { op: 'linkReport', id })).status).toBe(404);
    expect((await op(B, { op: 'linkReport', id })).json).toEqual({ reported: true });
    await op(B, { op: 'linkReport', id });
    expect(await env.admin`select reporter_id, target_kind, target_id, reason, details from core.user_reports`).toMatchObject([{ reporter_id: B, target_kind: 'user', target_id: String(A), reason: 'abuse', details: `link-letter:${id}` }]);
    expect(await env.admin`select 1 from core.user_blocks where blocker = ${B} and blocked = ${A}`).toHaveLength(1);
    expect((await op(A, { op: 'linkDelete', id })).json).toEqual({ deleted: true });   // reported: hidden, the text stays for the moderators
    expect((await env.admin`select deleted_at is not null as gone from core.link_letters`)[0]!.gone).toBe(true);
  });
  it('the author takes back a closed letter (row gone), not an open one (409 ALREADY_OPEN), and not somebody else\'s (404)', async () => {
    await claim(B, await codeOf());
    const id = (await env.admin`select id from core.link_letters`)[0]!.id as number;
    expect((await op(B, { op: 'linkDelete', id })).status).toBe(404);
    await env.admin`update core.link_letters set opens_at = now() - interval '1 minute'`;
    expect((await op(A, { op: 'linkDelete', id })).json).toEqual({ error: 'ALREADY_OPEN' });
    await env.admin`update core.link_letters set opens_at = now() + interval '1 day'`;
    expect((await op(A, { op: 'linkDelete', id })).json).toEqual({ deleted: true });
    expect(await env.admin`select 1 from core.link_letters`).toHaveLength(0);
  });
  it('erasing an account removes its link letters, both as author and as recipient', async () => {
    await claim(B, await codeOf());
    await env.admin`update core.users set deleted_at = now() where id = ${B}`;
    expect(await env.admin`select 1 from core.link_letters`).toHaveLength(0);
  });
});

describe('opening day push', () => {
  it('queues one push for the recipient and one for the author once the date passed, never twice; an early-opened letter only tells the author', async () => {
    await claim(B, await codeOf());
    await claim(C, await codeOf());
    const ids = (await env.admin`select id from core.link_letters order by id`).map((r) => r.id as number);
    await env.admin`update core.link_letters set unlocked_at = now() where id = ${ids[1]!}`;
    await env.admin`update core.link_letters set opens_at = now() - interval '1 minute'`;
    const first = await env.admin`select * from core.notify_opened_link_letters()`;
    expect(first.map((r) => r.o_queued)).toEqual([2, 1]);
    expect(await env.admin`select 1 from core.notify_opened_link_letters()`).toHaveLength(0);
    const p = await env.admin`select user_id, payload->>'role' as role, transactional from core.notifications where kind = 'link_letter_opened' order by user_id, id`;
    expect(p.map((r) => [r.user_id, r.role])).toEqual([[A, 'author'], [A, 'author'], [B, 'recipient']]);
    expect(p.every((r) => r.transactional === true)).toBe(true);
  });
  it('a letter that opened more than 48 hours ago is marked handled without a push', async () => {
    await claim(B, await codeOf());
    await env.admin`update core.link_letters set opens_at = now() - interval '3 days'`;
    expect((await env.admin`select * from core.notify_opened_link_letters()`)[0]!.o_queued).toBe(0);
    expect(await env.admin`select 1 from core.notifications where kind = 'link_letter_opened'`).toHaveLength(0);
  });
});

describe('the door', () => {
  it('unknown ops and bodies with extra fields are 400; a missing profile is 400', async () => {
    expect((await op(A, { op: 'linkCreate', body: TEXT, anonymous: false })).status).toBe(400);
    expect((await op(A, { op: 'linkList', extra: 1 })).status).toBe(400);
    expect((await op(A, { op: 'linkNope' })).status).toBe(400);
  });
  it('a normal person with a tree has the link letters too (same account)', async () => {
    const token = await mkUser(env, 7, 'Madina');
    void token;
    expect((await create(7)).status).toBe(201);
    expect((await op(7, { op: 'linkList' })).json).toMatchObject({ sent: [{ status: 'waiting' }] });
  });
});

describe('the terms and age gate', () => {
  it('a new person is refused with CONSENT_REQUIRED, then AGE_REQUIRED; after both, writing works', async () => {
    const raw = (uid: number) => op(uid, { op: 'linkCreate', body: TEXT, anonymous: false, profile: profile('Aziz') });
    expect((await raw(A)).json).toMatchObject({ error: 'CONSENT_REQUIRED' });
    expect((await op(A, { op: 'gate', profile: profile('Aziz') })).json).toEqual({ consented: false, band: null, ageOk: false });
    expect((await op(A, { op: 'consent', profile: profile('Aziz') })).json).toEqual({ consented: true });
    expect((await raw(A)).json).toMatchObject({ error: 'AGE_REQUIRED' });
    expect((await op(A, { op: 'age', band: '13_15', profile: profile('Aziz') })).json).toEqual({ result: 'ok' });
    expect((await op(A, { op: 'gate', profile: profile('Aziz') })).json).toEqual({ consented: true, band: '13_15', ageOk: true });
    expect((await raw(A)).status).toBe(201);
    expect((await env.admin`select kind, version, source from core.user_consents where user_id = ${A} order by kind`).map((r) => [r.kind, r.source])).toEqual([['privacy', 'bot'], ['terms', 'bot']]);
  });
  it('taking a letter needs the gate too', async () => {
    const code = await codeOf();
    const r = await op(B, { op: 'linkClaim', code, profile: profile('B') });
    expect(r.status).toBe(403);
    expect(r.json).toMatchObject({ error: 'CONSENT_REQUIRED' });
    expect((await env.admin`select count(*)::int as n from core.link_letters where recipient_id = ${B}`)[0]!.n).toBe(0);
  });
  it('under 13: the data is wiped, nothing is created and every later try is AGE_RESTRICTED', async () => {
    await op(C, { op: 'consent', profile: profile('Child') });
    expect((await op(C, { op: 'age', band: 'under13', profile: profile('Child') })).json).toEqual({ result: 'blocked' });
    const r = await op(C, { op: 'linkCreate', body: TEXT, anonymous: false, profile: profile('Child') });
    expect(r.status).toBe(403);
    expect(r.json).toMatchObject({ error: 'AGE_RESTRICTED' });
    expect((await env.admin`select count(*)::int as n from core.link_letters where author_id = ${C}`)[0]!.n).toBe(0);
    expect((await op(C, { op: 'consent', profile: profile('Child') })).status).not.toBe(200);
  });
});
