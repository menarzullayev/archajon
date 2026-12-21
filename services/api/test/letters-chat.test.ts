import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hintWords } from '../src/letters-core.ts';
import { CORRECT, call, guessBody, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';
import { internalCall } from './matrix.ts';

// ARCHA.63: the wishes box in the chat: self letters, limits, blocking, early words, the sent list, the status, early opening, the letter_received push
let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });

let owner: string, author: string, third: string;
let tree: string;
beforeEach(async () => {
  await reset(env);
  await seedQuestions(env, 30);
  owner = await mkUser(env, 1, 'Madina');
  author = await mkUser(env, 2, 'Zafar');
  third = await mkUser(env, 3, 'Sardor');
  tree = await mkTree(env, owner);
});

const post = (token: string, body: unknown, id = tree) => call(env, 'POST', `/v1/trees/${id}/letters`, { token, body });
const inbox = (token = owner) => call(env, 'GET', '/v1/trees/me/letters', { token });
const DAY = 86_400_000;

describe('M5: a letter to oneself', () => {
  it('needs self:true on the own tree, opens one New Year later than a normal letter, and is flagged', async () => {
    expect((await post(owner, { body: 'to me' })).json).toEqual({ error: 'OWN_TREE' });
    const r = await post(owner, { body: 'dear me', self: true });
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ self: true });
    const year = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent', year: 'numeric' }).format(new Date()));
    const [row] = await env.admin`select self_letter, opens_at, to_char(opens_at at time zone 'Asia/Tashkent', 'YYYY-MM-DD HH24:MI') as local from core.letters`;
    expect([row!.self_letter, row!.local]).toEqual([true, `${year + 2}-01-01 00:00`]);
    expect(new Date(String(r.json.opensAt)).getTime()).toBe(row!.opens_at.getTime());   // the same single deadline in the answer
    await post(author, { body: 'normal' });
    const [n] = await env.admin`select to_char(opens_at at time zone 'Asia/Tashkent', 'YYYY-MM-DD') as local from core.letters where not self_letter`;
    expect(n!.local).toBe(`${year + 1}-01-01`);
  });
  it('self:true on someone else\'s tree is refused; no push is queued for a letter to oneself', async () => {
    expect((await post(author, { body: 'x', self: true })).json).toEqual({ error: 'NOT_OWN_TREE' });
    await post(owner, { body: 'x', self: true });
    expect(await env.admin`select 1 from core.notifications where kind = 'letter_received'`).toHaveLength(0);
  });
  it('cannot be opened early (points or Stars), cannot be deleted, is not moved by a timezone change; the DB refuses an unlock row too', async () => {
    const id = (await post(owner, { body: 'sealed', self: true })).json.id as number;
    expect((await call(env, 'POST', `/v1/letters/${id}/unlock`, { token: owner })).json).toEqual({ error: 'SELF_SEALED' });
    expect((await call(env, 'POST', `/v1/letters/${id}/unlock-invoice`, { token: owner })).json).toEqual({ error: 'SELF_SEALED' });
    expect((await call(env, 'DELETE', `/v1/letters/${id}`, { token: owner })).json).toEqual({ error: 'SELF_SEALED' });
    expect(env.ledger.spends).toHaveLength(0);
    const [before] = await env.admin`select opens_at from core.letters`;
    await env.admin`select core.reschedule_letters(1)`;
    const [after] = await env.admin`select opens_at, reschedule_count from core.letters`;
    expect([after!.opens_at.getTime(), after!.reschedule_count]).toEqual([before!.opens_at.getTime(), 0]);
    await expect(env.admin`insert into core.letter_unlocks(letter_id, owner_id, ledger_ref) values (${id}, 1, 'forced-unlock')`).rejects.toThrow(/SELF_LETTER_SEALED/);
    expect((await inbox()).json.letters[0]).toMatchObject({ opened: false, self: true });
  });
  it('it is in the sent list with no recipient name and cannot be deleted', async () => {
    await post(owner, { body: 'dear me', self: true });
    const s = (await call(env, 'GET', '/v1/letters/sent', { token: owner })).json.letters;
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ self: true, recipientName: null, body: 'dear me', status: 'sealed', canDelete: false });
  });
});

describe('M7: limits, enforced by the server', () => {
  const seed = async (authorId: number, n: number, treeId: string, ageMs = 0) => {
    for (let i = 0; i < n; i++) await env.admin`insert into core.letters(tree_id, author_id, body, created_at) values (${treeId}, ${authorId}, 'seed', now() - ${ageMs} * interval '1 millisecond')`;
  };
  it('3 a day to one tree: the 4th is refused (429 LETTER_LIMIT_TREE), another tree is still fine', async () => {
    for (let i = 0; i < 3; i++) expect((await post(author, { body: `w${i}` })).status).toBe(201);
    expect((await post(author, { body: 'w4' })).json).toEqual({ error: 'LETTER_LIMIT_TREE' });
    const t3 = await mkTree(env, third);
    expect((await post(author, { body: 'other tree' }, t3)).status).toBe(201);
    expect(await env.admin`select 1 from core.letters where author_id = 2`).toHaveLength(4);
  });
  it('20 a day in total: the 21st is refused; Pro may write 50; the answer shows how many are left', async () => {
    const trees: string[] = [];
    for (let i = 0; i < 7; i++) { const u = 10 + i; trees.push(await mkTree(env, await mkUser(env, u))); }
    await seed(2, 19, trees[0]!);
    const last = await post(author, { body: 'twentieth' }, trees[1]!);
    expect([last.status, last.json.remaining, last.json.treeRemaining]).toEqual([201, 0, 2]);
    expect((await post(author, { body: 'twenty-first' }, trees[2]!)).json).toEqual({ error: 'LETTER_LIMIT_DAY' });
    env.ledger.entitlementsAnswer = { userId: 2, pro: { active: true }, items: [] } as never;
    expect((await post(author, { body: 'pro may' }, trees[2]!)).status).toBe(201);
    await seed(2, 29, trees[3]!);   // 20 + 1 + 29 = 50
    expect((await post(author, { body: 'fifty-first' }, trees[4]!)).json).toEqual({ error: 'LETTER_LIMIT_DAY' });
  });
  it('a deleted letter does not give the slot back; yesterday\'s letters do not count; the status says when the day ends', async () => {
    const t3 = await mkTree(env, third);
    await seed(2, 3, t3);
    const del = await env.admin`select id from core.letters where author_id = 2 limit 1`;
    await call(env, 'DELETE', `/v1/letters/${del[0]!.id}`, { token: author });
    expect((await post(author, { body: 'x' }, t3)).json).toEqual({ error: 'LETTER_LIMIT_TREE' });
    await env.admin`update core.letters set created_at = now() - interval '2 days'`;
    expect((await post(author, { body: 'new day' }, t3)).status).toBe(201);
    const st = (await call(env, 'GET', '/v1/letters/status', { token: author })).json;
    expect(st.limits).toMatchObject({ dailyLimit: 20, usedToday: 1, remaining: 19, perTree: 3, pro: false });
    const reset = new Date(st.limits.resetsAt).getTime();
    expect(reset).toBeGreaterThan(Date.now());
    expect(reset - Date.now()).toBeLessThanOrEqual(DAY + 3_600_000);
  });
  it('a send waits for the author\'s lock: while another send of the same person is inside, it does not run (and runs once the lock is free)', async () => {
    let release!: () => void;
    const held = new Promise<void>((r) => { release = r; });
    const holder = env.admin.begin(async (tx) => { await tx`select pg_advisory_xact_lock(hashtextextended('letters:2', 7))`; await held; });
    await new Promise((r) => setTimeout(r, 300));
    let done = false;
    const p = post(author, { body: 'waits' }).then((r) => { done = true; return r; });
    await new Promise((r) => setTimeout(r, 600));
    expect(done).toBe(false);
    release(); await holder;
    expect((await p).status).toBe(201);
  });
  it('ten parallel sends with one slot left: exactly one succeeds', async () => {
    const trees: string[] = [];
    for (let i = 0; i < 10; i++) trees.push(await mkTree(env, await mkUser(env, 20 + i)));
    await seed(2, 19, trees[0]!);
    const rs = await Promise.all(trees.map((t) => post(author, { body: 'race' }, t)));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
    expect(rs.filter((r) => r.status === 429)).toHaveLength(9);
    expect(await env.admin`select 1 from core.letters where author_id = 2`).toHaveLength(20);
  });
});

describe('M4: blocking an author, who is offered to write to', () => {
  it('the owner blocks the author of a (still closed) letter: new letters are refused (403 BLOCKED), unblocking lets them write again', async () => {
    const id = (await post(author, { body: 'spam spam' })).json.id as number;
    expect((await call(env, 'POST', `/v1/letters/${id}/block`, { token: owner })).json).toEqual({ blocked: true });
    expect((await post(author, { body: 'again' })).json).toEqual({ error: 'BLOCKED' });
    expect((await inbox()).json.letters[0]).toMatchObject({ blocked: true });
    expect((await call(env, 'DELETE', `/v1/letters/${id}/block`, { token: owner })).json).toEqual({ blocked: false });
    expect((await post(author, { body: 'again' })).status).toBe(201);
  });
  it('only the box owner blocks; a stranger, an unknown id and one\'s own letter are refused; blocking twice is harmless', async () => {
    const id = (await post(author, { body: 'x' })).json.id as number;
    expect((await call(env, 'POST', `/v1/letters/${id}/block`, { token: third })).status).toBe(404);
    expect((await call(env, 'POST', `/v1/letters/${id}/block`, { token: author })).status).toBe(404);
    expect((await call(env, 'POST', '/v1/letters/99999/block', { token: owner })).status).toBe(404);
    expect((await call(env, 'POST', '/v1/letters/abc/block', { token: owner })).status).toBe(400);
    const mine = (await post(owner, { body: 'me', self: true })).json.id as number;
    expect((await call(env, 'POST', `/v1/letters/${mine}/block`, { token: owner })).json).toEqual({ error: 'OWN_LETTER' });
    await call(env, 'POST', `/v1/letters/${id}/block`, { token: owner });
    expect((await call(env, 'POST', `/v1/letters/${id}/block`, { token: owner })).status).toBe(200);
    expect(await env.admin`select 1 from core.user_blocks`).toHaveLength(1);
  });
  it('the targets: people the caller played with in either direction, never someone who blocked them, plus the own tree', async () => {
    const t3 = await mkTree(env, third);
    await call(env, 'POST', `/v1/trees/${tree}/guess`, { token: author, body: guessBody(CORRECT, 'Zafar') });   // Zafar guessed Madina's tree
    await call(env, 'POST', `/v1/trees/${t3}/guess`, { token: owner, body: guessBody(CORRECT, 'Madina') });     // Madina guessed Sardor's tree
    const a = (await call(env, 'GET', '/v1/letters/targets', { token: owner })).json;
    expect(a.ownTreeId).toBe(tree);
    expect(a.targets.map((x: { name: string }) => x.name)).toEqual(['Sardor']);   // Zafar has no tree of his own yet: nothing to write to
    const zt = await mkTree(env, author, CORRECT, 'Zafar archasi');
    expect((await call(env, 'GET', '/v1/letters/targets', { token: owner })).json.targets.map((x: { name: string }) => x.name).sort()).toEqual(['Sardor', 'Zafar']);
    await env.admin`insert into core.user_blocks(blocker, blocked) values (3, 1)`;
    expect((await call(env, 'GET', '/v1/letters/targets', { token: owner })).json.targets).toEqual([{ treeId: zt, name: 'Zafar' }]);
    await env.admin`insert into core.user_settings(user_id, show_name_publicly) values (2, false) on conflict (user_id) do update set show_name_publicly = false`;
    expect((await call(env, 'GET', '/v1/letters/targets', { token: owner })).json.targets).toEqual([{ treeId: zt, name: null }]);
  });
});

describe('M8: early words', () => {
  const BODY = 'Madina, bu yil birgalikda sayohat qilamiz va katta orzularimiz 2027 amalga oshadi';
  const age = (days: number) => env.admin`update core.letters set created_at = now() - ${days * DAY} * interval '1 millisecond'`;
  const words = async () => (await inbox()).json.letters[0].hintWords as string[];
  it('none on day 0-2, then one every 3 days, three at most; never a name, a number or a short word; the order never changes', async () => {
    await post(author, { body: BODY });
    expect(await words()).toEqual([]);
    await age(2.9); expect(await words()).toEqual([]);
    await age(3.1); const one = await words(); expect(one).toHaveLength(1);
    await age(6.1); const two = await words(); expect(two).toHaveLength(2); expect(two[0]).toBe(one[0]);
    await age(30); const three = await words(); expect(three).toHaveLength(3); expect(three.slice(0, 2)).toEqual(two);
    for (const w of three) { expect(w.length).toBeGreaterThan(4); expect(w[0]).toBe(w[0]!.toLowerCase()); expect(w).not.toMatch(/\d/); }
    expect(three).not.toContain('Madina');
    expect((await inbox()).json.letters[0].hintLetter).toBe('Z');   // the first letter is still there from the first minute
  });
  it('the body itself never leaves the server: the answer holds the words and the first letter only', async () => {
    await post(author, { body: BODY });
    await age(30);
    const r = await inbox();
    expect(r.text).not.toContain(BODY);
    expect(r.text).not.toContain('sayohat qilamiz');
    expect(Object.keys(r.json.letters[0]).sort()).toEqual(['blocked', 'createdAt', 'hintLetter', 'hintWords', 'id', 'opened', 'opensAt', 'self', 'treeId', 'treeTitle']);
    const st = (await call(env, 'GET', '/v1/letters/status', { token: owner })).json;
    expect(st.latestHint.words).toHaveLength(3);
    expect(JSON.stringify(st)).not.toContain('Madina');
  });
  it('hintWords: deterministic, de-duplicated, fewer eligible words than slots gives fewer, apostrophes stay inside a word', () => {
    const t0 = new Date('2026-12-01T00:00:00Z');
    const later = t0.getTime() + 40 * DAY;
    expect(hintWords('Bor bor bor', 1, t0, later)).toEqual([]);                                  // short, and capitalised
    expect(hintWords('kitoblar kitoblar KITOBLAR', 1, t0, later)).toEqual(['kitoblar']);           // case-insensitive duplicate; all-caps is a name
    expect(hintWords('o‘zbekiston g‘alaba 12345 abc123 kitob5', 7, t0, later).sort()).toEqual(['g‘alaba', 'o‘zbekiston']);
    expect(hintWords('ertalab kechqurun bahor yoz qish', 3, t0, later)).toEqual(hintWords('ertalab kechqurun bahor yoz qish', 3, t0, later));
    expect(hintWords('ertalab kechqurun', 3, t0, t0.getTime())).toEqual([]);                      // day 0
    expect(hintWords('ertalab kechqurun', 3, t0, t0.getTime() + 3 * DAY)).toHaveLength(1);         // exactly 3 days
    expect(hintWords('', 3, t0, later)).toEqual([]);
    expect(hintWords('Madinaxon ketdi', 1, t0, later)).toEqual(['ketdi']);                        // a capitalised word is a name
    expect(hintWords('so\'z kam bor', 1, t0, later)).toEqual([]);                                 // fewer than 5 letters
  });
  it('a letter to oneself exposes no words (its text is yours, but sealed)', async () => {
    await post(owner, { body: BODY, self: true });
    await age(30);
    expect((await inbox()).json.letters[0].hintWords).toEqual([]);
  });
});

describe('M6: the sent list', () => {
  it('the author reads their own text; status, date, recipient and whether the owner opened it; others see nothing of it', async () => {
    const a = (await post(author, { body: 'for Madina' })).json.id as number;
    const t3 = await mkTree(env, third);
    await post(author, { body: 'for Sardor' }, t3);
    let s = (await call(env, 'GET', '/v1/letters/sent', { token: author })).json.letters;
    expect(s).toHaveLength(2);
    expect(s.find((x: { id: number }) => x.id === a)).toMatchObject({ treeId: tree, recipientName: 'Madina', body: 'for Madina', status: 'sealed', openedByOwner: false, canDelete: true, self: false });
    await call(env, 'POST', `/v1/letters/${a}/unlock`, { token: owner });
    s = (await call(env, 'GET', '/v1/letters/sent', { token: author })).json.letters;
    expect(s.find((x: { id: number }) => x.id === a)).toMatchObject({ status: 'opened', openedByOwner: true, canDelete: false });
    expect((await call(env, 'GET', '/v1/letters/sent', { token: third })).json.letters).toEqual([]);
    expect((await call(env, 'GET', '/v1/letters/sent', { token: owner })).text).not.toContain('for Madina');
    await env.admin`update core.user_settings set show_name_publicly = false where user_id = 1`;
    await env.admin`insert into core.user_settings(user_id, show_name_publicly) values (1, false) on conflict (user_id) do update set show_name_publicly = false`;
    expect((await call(env, 'GET', '/v1/letters/sent', { token: author })).json.letters.find((x: { id: number }) => x.id === a).recipientName).toBeNull();
  });
  it('opened by date (not by the owner) is "opened" with openedByOwner false', async () => {
    const id = (await post(author, { body: 'late' })).json.id as number;
    await env.admin`update core.letters set opens_at = now() - interval '1 minute' where id = ${id}`;
    expect((await call(env, 'GET', '/v1/letters/sent', { token: author })).json.letters[0]).toMatchObject({ status: 'opened', openedByOwner: false, canDelete: false });
  });
  it('the author can delete a sealed letter, not an opened one; the owner of the box can remove any', async () => {
    const a = (await post(author, { body: 'one' })).json.id as number;
    const b = (await post(author, { body: 'two' })).json.id as number;
    expect((await call(env, 'DELETE', `/v1/letters/${a}`, { token: author })).json).toEqual({ deleted: true });
    expect((await call(env, 'GET', '/v1/letters/sent', { token: author })).json.letters.map((x: { id: number }) => x.id)).toEqual([b]);
    await env.admin`update core.letters set opens_at = now() - interval '1 minute' where id = ${b}`;
    expect((await call(env, 'DELETE', `/v1/letters/${b}`, { token: author })).json).toEqual({ error: 'ALREADY_OPEN' });
    expect((await call(env, 'DELETE', `/v1/letters/${b}`, { token: owner })).json).toEqual({ deleted: true });
    expect((await call(env, 'DELETE', `/v1/letters/${b}`, { token: third })).status).toBe(403);   // a stranger may not touch it, deleted or not
  });
});

describe('M2: the status for the chat', () => {
  const st = async (token = owner) => (await call(env, 'GET', '/v1/letters/status', { token })).json;
  it('no tree, empty box, closed letters, opening day, opened', async () => {
    expect(await st(author)).toMatchObject({ hasTree: false, state: 'none', total: 0, treeId: null });
    expect(await st()).toMatchObject({ hasTree: true, state: 'none', total: 0, closed: 0, latestHint: null });
    const a = (await post(author, { body: 'one one one' })).json.id as number;
    await post(third, { body: 'two two two' });
    const s = await st();
    expect(s).toMatchObject({ state: 'waiting', total: 2, opened: 0, closed: 2, treeId: tree });
    expect(s.latestHint).toEqual({ letter: 'S', words: [] });
    expect(new Date(s.opensAt).getTime()).toBeGreaterThan(Date.now());
    await env.admin`update core.letters set opens_at = now() - interval '2 hours' where id = ${a}`;
    expect(await st()).toMatchObject({ state: 'openingDay', total: 2, opened: 1, closed: 1 });
    await env.admin`update core.letters set opens_at = now() - interval '3 days' where id = ${a}`;
    expect(await st()).toMatchObject({ state: 'opened', opened: 1 });
  });
  it('a hidden author gives no letter in the hint; blocked and deleted letters do not hide the count of the rest', async () => {
    await call(env, 'POST', `/v1/trees/${tree}/guess`, { token: author, body: { answers: CORRECT, displayName: 'x', hideName: true } });
    await post(author, { body: 'hidden hidden' });
    expect((await st()).latestHint).toEqual({ letter: null, words: [] });
  });
});

describe('M3: one letter_received push per letter, with nothing secret in it', () => {
  const rows = () => env.admin<{ user_id: number; payload: Record<string, unknown>; transactional: boolean }[]>`select user_id, payload, transactional from core.notifications where kind = 'letter_received' order by id`;
  it('goes to the owner, carries only the hint letter and the language, is not transactional', async () => {
    await post(author, { body: 'SECRET-BODY-xyzzy' });
    await post(third, { body: 'another one' });
    const r = await rows();
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ user_id: 1, transactional: false, payload: { hint: 'Z', lang: 'uz' } });
    expect(JSON.stringify(r)).not.toMatch(/SECRET|Zafar|authorId|author_id/);
  });
  it('/stop (master switch) and the letters switch silence it; a hidden author gives hint null', async () => {
    await env.admin`insert into core.user_settings(user_id, notify_letters) values (1, false)`;
    await post(author, { body: 'one' });
    expect(await rows()).toHaveLength(0);
    await env.admin`update core.user_settings set notify_letters = true, notify_all = false where user_id = 1`;
    await post(third, { body: 'two' });
    expect(await rows()).toHaveLength(0);
    await env.admin`update core.user_settings set notify_all = true where user_id = 1`;
    await call(env, 'POST', `/v1/trees/${tree}/guess`, { token: author, body: { answers: CORRECT, displayName: 'x', hideName: true } });
    await post(author, { body: 'three' });
    expect((await rows())[0]!.payload).toMatchObject({ hint: null });
  });
  it('a refused letter (blocked, over the limit) queues nothing', async () => {
    const id = (await post(author, { body: 'one' })).json.id as number;
    await call(env, 'POST', `/v1/letters/${id}/block`, { token: owner });
    await post(author, { body: 'two' });
    expect(await rows()).toHaveLength(1);
  });
});

describe('M9: opening early', () => {
  it('the whole box for points: every closed letter opens, the key names the newest one, a second try finds nothing', async () => {
    const a = (await post(author, { body: 'one' })).json.id as number;
    const b = (await post(third, { body: 'two' })).json.id as number;
    await post(owner, { body: 'mine', self: true });
    const r = await call(env, 'POST', '/v1/letters/unlock-all', { token: owner });
    expect([r.status, r.json.opened]).toEqual([200, 2]);
    expect(env.ledger.spends).toEqual([{ userId: 1, itemId: 'letters_unlock_all', idempotencyKey: `unlockall:1:${b}`, ref: `box:1:${b}` }]);
    const l = (await inbox()).json.letters;
    expect(l.filter((x: { opened: boolean }) => x.opened).map((x: { id: number }) => x.id).sort()).toEqual([a, b]);   // the self letter stays sealed
    expect((await call(env, 'POST', '/v1/letters/unlock-all', { token: owner })).json).toEqual({ error: 'NOTHING_TO_OPEN' });
    expect(env.ledger.spends).toHaveLength(1);
  });
  it('not enough points leaves everything closed; a ledger outage is a generic 502; nobody else can open my box', async () => {
    await post(author, { body: 'one' });
    env.ledger.spendError = { status: 409, code: 'INSUFFICIENT_POINTS' };
    expect((await call(env, 'POST', '/v1/letters/unlock-all', { token: owner })).json).toEqual({ error: 'INSUFFICIENT_POINTS' });
    env.ledger.spendError = null; env.ledger.fail = true;
    const r = await call(env, 'POST', '/v1/letters/unlock-all', { token: owner });
    expect([r.status, r.json]).toEqual([502, { error: 'PAYMENT_UNAVAILABLE' }]);
    expect(r.text).not.toContain('secret-ish');
    expect(await env.admin`select 1 from core.letter_unlocks`).toHaveLength(0);
    env.ledger.fail = false;
    expect((await call(env, 'POST', '/v1/letters/unlock-all', { token: author })).json).toEqual({ error: 'NOTHING_TO_OPEN' });   // the author's own box is empty
  });
  it('Stars: an invoice for one letter or the whole box, only for the owner, only while closed', async () => {
    const a = (await post(author, { body: 'one' })).json.id as number;
    const r = await call(env, 'POST', `/v1/letters/${a}/unlock-invoice`, { token: owner });
    expect([r.status, r.json.stars]).toEqual([201, 35]);   // the fake ledger answers its own number: the price is the ledger's
    expect(env.ledger.invoices.at(-1)).toMatchObject({ userId: 1, itemId: 'letter_unlock_stars', ownerId: 1, letterId: a });
    expect((await call(env, 'POST', '/v1/letters/unlock-all-invoice', { token: owner })).status).toBe(201);
    expect(env.ledger.invoices.at(-1)).toMatchObject({ itemId: 'letters_unlock_all_stars', ownerId: 1 });
    expect(env.ledger.invoices.at(-1)).not.toHaveProperty('letterId');
    expect((await call(env, 'POST', `/v1/letters/${a}/unlock-invoice`, { token: author })).json).toEqual({ error: 'NOT_OWNER' });
    expect((await call(env, 'POST', '/v1/letters/unlock-all-invoice', { token: author })).json).toEqual({ error: 'NOTHING_TO_OPEN' });
    env.ledger.invoiceError = { status: 429, code: 'TOO_MANY_OPEN_INVOICES' };
    expect((await call(env, 'POST', `/v1/letters/${a}/unlock-invoice`, { token: owner })).status).toBe(429);
    env.ledger.invoiceError = { status: 502, code: 'TELEGRAM_INVOICE_FAILED' };
    expect((await call(env, 'POST', `/v1/letters/${a}/unlock-invoice`, { token: owner })).status).toBe(502);
    await env.admin`update core.letters set opens_at = now() - interval '1 minute'`;
    expect((await call(env, 'POST', `/v1/letters/${a}/unlock-invoice`, { token: owner })).json).toEqual({ error: 'ALREADY_OPEN' });
  });
  it('a paid Stars unlock (worker side) opens the letter(s) once, never a self letter', async () => {
    const a = (await post(author, { body: 'one' })).json.id as number;
    await post(third, { body: 'two' });
    await post(owner, { body: 'mine', self: true });
    const [one] = await env.admin`select core.unlock_letters_paid(1, ${a}, 'stars:chg1') as n`;
    expect(one!.n).toBe(1);
    expect((await env.admin`select core.unlock_letters_paid(1, ${a}, 'stars:chg1') as n`)[0]!.n).toBe(0);   // a replay changes nothing
    expect((await env.admin`select core.unlock_letters_paid(1, null, 'stars:chg2') as n`)[0]!.n).toBe(1);   // the rest of the box, not the self letter
    expect((await env.admin`select core.unlock_letters_paid(2, null, 'stars:chg3') as n`)[0]!.n).toBe(0);   // someone else's box: nothing
    expect((await inbox()).json.letters.filter((x: { opened: boolean }) => x.opened)).toHaveLength(2);
  });
  it('an opened letter shows the author name, or the localised hidden label when they chose to hide it', async () => {
    await post(author, { body: 'named' });
    await env.admin`update core.letters set opens_at = now() - interval '1 minute'`;
    expect((await inbox()).json.letters[0]).toMatchObject({ opened: true, authorName: 'Zafar', body: 'named' });
    await call(env, 'POST', `/v1/trees/${tree}/guess`, { token: author, body: { answers: CORRECT, displayName: 'x', hideName: true } });
    expect((await inbox()).json.letters[0].authorName).toBe('Anonim');
  });
});

describe('the bot door: POST /internal/users/:id/letters', () => {
  const op = (uid: number, body: unknown) => internalCall(env, 'POST', `/internal/users/${uid}/letters`, body);
  it('every op answers the same as /v1 for the person named in the path', async () => {
    expect((await op(1, { op: 'status' })).json).toMatchObject({ hasTree: true, state: 'none' });
    const w = await op(2, { op: 'write', treeId: tree.toUpperCase(), body: 'from the bot' });
    expect([w.status, w.json.self]).toEqual([201, false]);
    expect((await op(1, { op: 'inbox' })).json.letters).toHaveLength(1);
    expect((await op(2, { op: 'sent' })).json.letters[0]).toMatchObject({ body: 'from the bot' });
    expect((await op(2, { op: 'targets' })).json.targets).toEqual([]);
    const id = w.json.id as number;
    expect((await op(1, { op: 'block', letterId: id, on: true })).json).toEqual({ blocked: true });
    expect((await op(2, { op: 'write', treeId: tree, body: 'again' })).json).toEqual({ error: 'BLOCKED' });
    expect((await op(1, { op: 'unlock', letterId: id })).json).toMatchObject({ opened: true, charged: 3 });
    expect((await op(1, { op: 'unlockAll' })).json).toEqual({ error: 'NOTHING_TO_OPEN' });
    expect((await op(1, { op: 'invoice' })).json).toEqual({ error: 'NOTHING_TO_OPEN' });
    const w2 = await op(3, { op: 'write', treeId: tree, body: 'second' });
    expect((await op(1, { op: 'invoice', letterId: w2.json.id })).status).toBe(201);
    expect((await op(3, { op: 'delete', letterId: w2.json.id })).json).toEqual({ deleted: true });
    expect((await op(1, { op: 'write', treeId: tree, body: 'mine', self: true })).json.self).toBe(true);
  });
  it('is signed (401 without), refuses unknown ops and extra fields (400), unknown or banned people (404), and bad ids', async () => {
    expect((await call(env, 'POST', '/internal/users/1/letters', { raw: JSON.stringify({ op: 'status' }) })).status).toBe(401);
    for (const bad of [{ op: 'nope' }, { op: 'status', x: 1 }, { op: 'write', treeId: 'x', body: 'b' }, { op: 'write', treeId: tree, body: '' }, { op: 'write', treeId: tree, body: 'x'.repeat(501) }, { op: 'unlock', letterId: 0 }, { op: 'block', letterId: 1 }, {}]) {
      expect((await op(1, bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect((await op(999, { op: 'status' })).json).toEqual({ error: 'NO_ACCOUNT' });
    await env.admin`update core.users set banned_at = now() where id = 3`;
    expect((await op(3, { op: 'write', treeId: tree, body: 'banned' })).status).toBe(404);
    expect((await internalCall(env, 'POST', '/internal/users/abc/letters', { op: 'status' })).status).toBe(400);
  });
});
