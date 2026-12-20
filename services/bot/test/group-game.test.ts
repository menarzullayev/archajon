// Owner decision 81: the group game "Kim yaxshi biladi" against the real test Postgres (migration 0056), a fake Telegram and a fake API.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { GROUP_GAME, gg, ggFill } from '@archajon/shared';
import { createGroupGame, gameButtonData, type GroupGame } from '../src/group-game.js';
import { pgGameStore, rank, rewardDay, winners, type GameStore } from '../src/group-game-store.js';
import type { GroupGameApi } from '../src/ports.js';
import { t } from '../src/i18n.js';
import { FakeTelegram, U, USERNAME, connect, msg, setup, uid } from './helpers.js';

const sql = connect();
afterAll(() => sql.end());
// the sweeper looks at EVERY game in the database, so each test starts from an empty game table
beforeEach(async () => { await sql`delete from bot.group_games`; });
const x = gg('en');
const T0 = new Date('2026-12-21T10:00:00Z');

class FakeGameApi implements GroupGameApi {
  failQuestions = false; failReward = 0; refuse = new Set<number>(); noAccount = new Set<number>();
  asked: { lang: string; userIds: number[] }[] = [];
  rewards: { gameId: string; userId: number; place: number }[] = [];
  private seen = new Set<string>();
  async questions(lang: string, userIds: number[]) {
    this.asked.push({ lang, userIds });
    if (this.failQuestions) throw new Error('api down');
    return userIds.map((id, i) => ({ body: `Q${i + 1} about ${id}`, options: ['red', 'green', 'blue', 'gold'], own: false }));
  }
  async reward(gameId: string, userId: number, place: 1 | 2 | 3) {
    this.rewards.push({ gameId, userId, place });
    if (this.failReward > 0) { this.failReward--; throw new Error('api down'); }
    const key = `${gameId}:${userId}`;
    const duplicate = this.seen.has(key);
    this.seen.add(key);
    return { status: this.refuse.has(userId) ? ('refused' as const) : duplicate ? ('duplicate' as const) : ('paid' as const), hasAccount: !this.noAccount.has(userId) };
  }
}

interface World { tg: FakeTelegram; api: FakeGameApi; store: GameStore; g: GroupGame; clock: { now: Date }; log: string[] }
function world(): World {
  const tg = new FakeTelegram();
  const api = new FakeGameApi();
  const store = pgGameStore(sql);
  const clock = { now: T0 };
  const log: string[] = [];
  const g = createGroupGame({ store, api, tg, botLink: `https://t.me/${USERNAME}`, now: () => clock.now, rand: () => 0, log: (m) => log.push(m) });
  return { tg, api, store, g, clock, log };
}
const advance = (w: World, seconds: number) => { w.clock.now = new Date(w.clock.now.getTime() + seconds * 1000); };
const chatId = () => -(1_000_000_000 + uid());
const person = (name = 'P') => ({ id: uid(), name: `${name}${nextName++}` });
let nextName = 1;
const cbSeq = { n: 0 };

/** The text and buttons the message with this id shows now (the game edits its messages in place). */
const shownIn = (w: World, chat: number) => [...w.tg.shown.entries()].filter(([k]) => k.startsWith(`${chat}:`)).map(([k, v]) => ({ id: Number(k.split(':')[1]), ...v }));
const lastShown = (w: World, chat: number) => shownIn(w, chat).at(-1)!;
const press = async (w: World, chat: number, from: { id: number; name: string }, data: string) => {
  const id = `cb${++cbSeq.n}`;
  const handled = await w.g.press({ id, data, chatId: chat, from });
  return { handled, toast: w.tg.callbacks.find((c) => c.id === id)?.text };
};
const gameOf = async (w: World, chat: number) => (await w.store.openGameOf(chat))!;
const snap = async (w: World, id: string) => (await w.store.snapshot(id))!;
const option = async (w: World, id: string, i: number) => { const s = await snap(w, id); return gameButtonData.option(id, s.game.round, i); };

/** a lobby of `n` people in a fresh group; people[0] opened it */
async function lobby(w: World, n: number) {
  const chat = chatId();
  const people = Array.from({ length: n }, () => person());
  await w.g.open(chat, people[0]!, 'en');
  const id = await gameOf(w, chat);
  for (const p of people.slice(1)) expect((await press(w, chat, p, gameButtonData.join(id))).toast).toBe(x.tJoined);
  return { chat, people, id };
}
/** plays the round that is on screen: the chosen person marks `correct`, the others guess as in `guesses` (user id -> option); then the sweeper moves on (result pause) */
async function playRound(w: World, chat: number, id: string, guesses: Record<number, number>, correct = 0) {
  const s = await snap(w, id);
  const about = s.players.find((p) => p.userId === s.round!.aboutUser)!;
  expect((await press(w, chat, { id: about.userId, name: about.name }, await option(w, id, correct))).toast).toBe(x.tMarked);
  for (const [u, o] of Object.entries(guesses)) {
    const p = s.players.find((q) => q.userId === Number(u))!;
    expect((await press(w, chat, { id: p.userId, name: p.name }, await option(w, id, o))).toast).toBe(x.tAccepted);
  }
}
const toNextScreen = async (w: World) => { advance(w, GROUP_GAME.guessSeconds + 1); await w.g.tick(); advance(w, GROUP_GAME.resultSeconds + 1); await w.g.tick(); };

describe('the lobby', () => {
  it('opens with the opener listed, joins each person once, and a second /qorbobo points to the open game instead of a new one', async () => {
    const w = world();
    const chat = chatId(); const [a, b] = [person('Ali'), person('Vali')];
    await w.g.open(chat, a, 'en');
    expect(lastShown(w, chat).text).toContain(`${x.title}`);
    expect(lastShown(w, chat).text).toContain(`1. ${a.name}`);
    expect(lastShown(w, chat).buttons[0]!.map((bn) => bn.text)).toEqual([x.btnJoin, x.btnBegin]);
    const id = await gameOf(w, chat);
    expect((await press(w, chat, b, gameButtonData.join(id))).toast).toBe(x.tJoined);
    expect((await press(w, chat, b, gameButtonData.join(id))).toast).toBe(x.tAlready);
    expect(lastShown(w, chat).text).toContain(`2. ${b.name}`);
    expect(shownIn(w, chat)).toHaveLength(1);   // the lobby message was edited, not repeated
    await w.g.open(chat, b, 'en');
    expect(w.tg.sent.at(-1)!.text).toBe(x.alreadyOpen);
    expect(shownIn(w, chat)).toHaveLength(1);
    expect(await sql`select 1 from bot.group_games where chat_id = ${chat}`).toHaveLength(1);
  });

  it('holds at most 20 people', async () => {
    const w = world();
    const { chat, id } = await lobby(w, GROUP_GAME.maxPlayers);
    expect((await press(w, chat, person(), gameButtonData.join(id))).toast).toBe(x.tFull);
  });

  it('starts only with 3+ people and only by the opener or a group admin; the questions come in the group language', async () => {
    const w = world();
    const chat = chatId(); const [a, b, c, d] = [person(), person(), person(), person()];
    await w.g.open(chat, a, 'ru');
    const id = await gameOf(w, chat);
    await press(w, chat, b, gameButtonData.join(id));
    expect((await press(w, chat, a, gameButtonData.begin(id))).toast).toBe(ggFill(gg('ru').tNeed, { n: 3 }));
    await press(w, chat, c, gameButtonData.join(id));
    expect((await press(w, chat, b, gameButtonData.begin(id))).toast).toBe(gg('ru').tWho);   // a plain member
    expect(w.api.asked).toHaveLength(0);
    w.tg.admins.add(d.id);
    expect((await press(w, chat, d, gameButtonData.begin(id))).toast).toBeUndefined();   // an admin who is not even in the list may start it
    expect(w.api.asked).toEqual([{ lang: 'ru', userIds: expect.any(Array) }]);
    expect((await snap(w, id)).game.state).toBe('playing');
    expect((await press(w, chat, a, gameButtonData.begin(id))).toast).toBe(gg('ru').tClosed);   // a second press: the game is already running
    expect((await press(w, chat, d, gameButtonData.join(id))).toast).toBe(gg('ru').tClosed);   // no joining after the start
  });

  it('keeps the lobby when the questions cannot be loaded', async () => {
    const w = world();
    const { chat, people, id } = await lobby(w, 3);
    w.api.failQuestions = true;
    expect((await press(w, chat, people[0]!, gameButtonData.begin(id))).toast).toBe(x.tNoQuestions);
    expect((await snap(w, id)).game.state).toBe('lobby');
    w.api.failQuestions = false;
    expect((await press(w, chat, people[0]!, gameButtonData.begin(id))).toast).toBeUndefined();
    expect((await snap(w, id)).game.state).toBe('playing');
  });
});

describe('a round', () => {
  async function started(n = 4) {
    const w = world();
    const l = await lobby(w, n);
    await press(w, l.chat, l.people[0]!, gameButtonData.begin(l.id));
    return { w, ...l };
  }

  it('shows the lobby as a short note and the first question in a new message; only the chosen person can mark, the others get a toast', async () => {
    const { w, chat, people, id } = await started();
    const msgs = shownIn(w, chat);
    expect(msgs).toHaveLength(2);
    expect(msgs[0]!.buttons).toEqual([]);                     // the lobby: buttons gone
    expect(msgs[0]!.text).toContain('The game has started');
    const round = msgs[1]!;
    expect(round.text).toContain(`1/5 · A question about ${people[0]!.name}`);
    expect(round.text).toContain(ggFill(x.markAsk, { name: people[0]!.name }));
    expect(round.buttons.map((r) => r[0]!.text)).toEqual(['red', 'green', 'blue', 'gold']);
    for (const r of round.buttons) expect(Buffer.byteLength((r[0] as { callbackData: string }).callbackData)).toBeLessThanOrEqual(64);
    expect((await press(w, chat, people[1]!, await option(w, id, 2))).toast).toBe(ggFill(x.tWait, { name: people[0]!.name }));
    expect((await snap(w, id)).game.phase).toBe('mark');
    expect((await press(w, chat, people[0]!, await option(w, id, 1))).toast).toBe(x.tMarked);
    const after = shownIn(w, chat)[1]!;
    expect(after.text).toContain(ggFill(x.guessAsk, { name: people[0]!.name, s: 30 }));
    expect(after.text).not.toContain('green');                // nothing tells what was marked
    expect(after.buttons).toEqual(round.buttons);             // the very same four buttons
    expect(JSON.stringify(after)).not.toMatch(/"correct"/);
    expect(shownIn(w, chat)).toHaveLength(2);                 // edited in place, nothing new
  });

  it('takes one guess per person, none from the chosen person or from outsiders, and closes at once when everyone has answered', async () => {
    const { w, chat, people, id } = await started(4);
    await press(w, chat, people[0]!, await option(w, id, 1));
    expect((await press(w, chat, people[0]!, await option(w, id, 3))).toast).toBe(x.tOwn);
    expect((await press(w, chat, person(), await option(w, id, 1))).toast).toBe(x.tNotPlayer);
    expect((await press(w, chat, people[1]!, await option(w, id, 1))).toast).toBe(x.tAccepted);
    expect((await press(w, chat, people[1]!, await option(w, id, 2))).toast).toBe(x.tTwice);   // cannot change it
    expect((await snap(w, id)).guesses).toEqual([{ userId: people[1]!.id, option: 1 }]);
    await press(w, chat, people[2]!, await option(w, id, 0));
    expect((await snap(w, id)).game.phase).toBe('guess');
    await press(w, chat, people[3]!, await option(w, id, 1));
    const s = await snap(w, id);
    expect(s.game.phase).toBe('result');                      // everybody answered: no waiting for the 30 seconds
    expect(s.players.map((p) => [p.userId === people[1]!.id || p.userId === people[3]!.id ? 1 : 0, p.score])).toEqual([[0, 0], [1, 1], [0, 0], [1, 1]]);
    const text = shownIn(w, chat)[1]!.text;
    expect(text).toContain('Correct answer: green');
    expect(text).toContain(`Got it: ${people[1]!.name}, ${people[3]!.name}`);
    expect(shownIn(w, chat)[1]!.buttons).toEqual([]);
    expect((await press(w, chat, people[2]!, await option(w, id, 1))).toast).toBe(x.tLate);
  });

  it('closes after 30 seconds with whoever answered, then the next round is a NEW message about the next person', async () => {
    const { w, chat, people, id } = await started(4);
    await press(w, chat, people[0]!, await option(w, id, 0));
    await press(w, chat, people[1]!, await option(w, id, 0));
    advance(w, 29); await w.g.tick();
    expect((await snap(w, id)).game.phase).toBe('guess');
    expect((await press(w, chat, people[2]!, await option(w, id, 0))).toast).toBe(x.tAccepted);   // still inside the 30 seconds
    advance(w, 2); await w.g.tick();
    expect((await snap(w, id)).game.phase).toBe('result');
    expect((await press(w, chat, people[3]!, await option(w, id, 0))).toast).toBe(x.tLate);
    expect((await snap(w, id)).players.map((p) => p.score)).toEqual([0, 1, 1, 0]);
    advance(w, GROUP_GAME.resultSeconds - 1); await w.g.tick();
    expect((await snap(w, id)).game.round).toBe(1);           // the result stays alone for a few seconds
    advance(w, 2); await w.g.tick();
    const s = await snap(w, id);
    expect([s.game.round, s.game.phase, s.round!.aboutUser]).toEqual([2, 'mark', people[1]!.id]);
    expect(shownIn(w, chat)).toHaveLength(3);                 // lobby note, round 1 (now its result), round 2
    expect(shownIn(w, chat)[1]!.text).toContain('Correct answer: red');
    expect(shownIn(w, chat)[2]!.text).toContain(`2/5 · A question about ${people[1]!.name}`);
    // the old round's buttons are dead
    expect((await press(w, chat, people[2]!, gameButtonData.option(id, 1, 0))).toast).toBe(x.tStale);
  });

  it('skips a round whose chosen person never marks (120 s), with no points', async () => {
    const { w, chat, people, id } = await started(3);
    advance(w, GROUP_GAME.markSeconds - 1); await w.g.tick();
    expect((await snap(w, id)).game.phase).toBe('mark');
    advance(w, 2); await w.g.tick();
    expect((await snap(w, id)).game.phase).toBe('result');
    expect(shownIn(w, chat)[1]!.text).toContain(`${people[0]!.name} didn't answer`);
    expect((await snap(w, id)).players.every((p) => p.score === 0)).toBe(true);
  });

  it('ignores a button that belongs to another group', async () => {
    const { w, chat, people, id } = await started(3);
    const r = await press(w, chat - 1, people[0]!, await option(w, id, 0));
    expect([r.handled, r.toast]).toEqual([true, undefined]);
    expect((await snap(w, id)).game.phase).toBe('mark');
    expect((await press(w, chat, people[0]!, 'gg:zzz')).handled).toBe(false);   // not a game button at all
  });
});

describe('a whole game', () => {
  async function playAll(w: World, chat: number, id: string, plan: (round: number, others: number[]) => Record<number, number>) {
    for (let r = 1; r <= 5; r++) {
      const s = await snap(w, id);
      expect(s.game.round).toBe(r);
      const others = s.players.filter((p) => p.userId !== s.round!.aboutUser).map((p) => p.userId);
      await playRound(w, chat, id, plan(r, others));
      await w.g.tick(); advance(w, GROUP_GAME.resultSeconds + 1); await w.g.tick();
    }
  }

  it('5 players: every round is about a different person; ranking, 5/3/1 points through the API, one final message', async () => {
    const w = world();
    const { chat, people, id } = await lobby(w, 5);
    await press(w, chat, people[0]!, gameButtonData.begin(id));
        // person 1 always guesses right (option 0 = what everybody marks), person 2 right in 3 rounds, person 3 in 1, the rest never
    await playAll(w, chat, id, (r, others) => { const right = (u: number) => (u === people[1]!.id ? true : u === people[2]!.id ? r <= 3 : u === people[3]!.id ? r === 1 : false); return Object.fromEntries(others.map((u) => [u, right(u) ? 0 : 3])); });
    const s = await snap(w, id);
    expect(s.game.state).toBe('finished');
    expect(await sql`select about_user from bot.group_game_rounds where game_id = ${id} order by no`.then((r) => r.map((x2) => Number(x2.about_user)))).toEqual(people.map((p) => p.id));
    // person 1 was chosen in round 2 (no guess) so 4 right; person 2: rounds 1-3 minus own round 3 -> check from the database, not by hand
    const scores = Object.fromEntries(s.players.map((p) => [p.userId, p.score]));
    expect(scores[people[1]!.id]).toBe(4);
    expect(scores[people[2]!.id]).toBe(2);                    // right in rounds 1 and 2; round 3 was about them
    expect(scores[people[3]!.id]).toBe(1);
    expect(scores[people[0]!.id]).toBe(0);
    expect(w.api.rewards.map((r) => [r.userId, r.place])).toEqual([[people[1]!.id, 1], [people[2]!.id, 2], [people[3]!.id, 3]]);
    expect(new Set(w.api.rewards.map((r) => r.gameId))).toEqual(new Set([id]));
    const fin = lastShown(w, chat);
    expect(fin.text).toContain(x.finalTitle);
    expect(fin.text).toContain(`🥇 ${people[1]!.name} — ✅ 4`);
    expect(fin.text).toContain(`🥈 ${people[2]!.name} — ✅ 2`);
    expect(fin.text).toContain(`🥉 ${people[3]!.name} — ✅ 1`);
    expect(fin.text).toContain(`🥇 ${people[1]!.name} +5`);
    expect(fin.text).toContain(`🥉 ${people[3]!.name} +1`);
    expect(fin.buttons[0]![0]).toMatchObject({ text: t('en', 'btnMakeTree'), url: `https://t.me/${USERNAME}` });
    expect(shownIn(w, chat)).toHaveLength(7);                 // lobby note, 5 rounds, the ranking
    // the sweeper does not pay twice nor draw the ranking again
    const sentBefore = w.tg.sent.length;
    advance(w, 120); await w.g.tick(); await w.g.tick();
    expect(w.api.rewards).toHaveLength(3);
    expect(w.tg.sent.slice(sentBefore).map((m) => m.text.slice(0, 60))).toEqual([]);
  });

  it('3 players: the five rounds come round again (A, B, C, A, B)', async () => {
    const w = world();
    const { chat, people, id } = await lobby(w, 3);
    await press(w, chat, people[0]!, gameButtonData.begin(id));
    expect(w.api.asked[0]!.userIds).toEqual([0, 1, 2, 0, 1].map((i) => people[i]!.id));
    expect(await sql`select about_user from bot.group_game_rounds where game_id = ${id} order by no`.then((r) => r.map((q) => Number(q.about_user)))).toEqual([0, 1, 2, 0, 1].map((i) => people[i]!.id));
  });

  it('nobody scored: no points, no reward claim, the group may still earn today', async () => {
    const w = world();
    const { chat, people, id } = await lobby(w, 3);
    await press(w, chat, people[0]!, gameButtonData.begin(id));
    for (let r = 1; r <= 5; r++) {   // the chosen person marks, nobody guesses: the round closes by the clock
      const s = await snap(w, id);
      const about = s.players.find((q) => q.userId === s.round!.aboutUser)!;
      await press(w, chat, { id: about.userId, name: about.name }, await option(w, id, 0));
      advance(w, GROUP_GAME.guessSeconds + 1); await w.g.tick(); advance(w, GROUP_GAME.resultSeconds + 1); await w.g.tick();
    }
    expect((await snap(w, id)).game.state).toBe('finished');
    expect(lastShown(w, chat).text).toContain(x.noScorers);
    expect(w.api.rewards).toEqual([]);
    expect((await snap(w, id)).game.rewarded).toBe(false);
  });
});

describe('races', () => {
  it('many sweepers and presses at the same moment move a round exactly once and score each guess once', async () => {
    const w = world();
    const { chat, people, id } = await lobby(w, 4);
    await press(w, chat, people[0]!, gameButtonData.begin(id));
    await press(w, chat, people[0]!, await option(w, id, 0));
    await press(w, chat, people[1]!, await option(w, id, 0));
    advance(w, 31);
    const closes = await Promise.all(Array.from({ length: 8 }, () => w.store.closeRound(id, w.clock.now)));
    expect(closes.filter(Boolean)).toHaveLength(1);
    expect((await snap(w, id)).players.map((p) => p.score)).toEqual([0, 1, 0, 0]);
    advance(w, 5);
    const adv = await Promise.all(Array.from({ length: 8 }, () => w.store.advance(id, w.clock.now)));
    expect(adv.filter((a) => a.k === 'next')).toHaveLength(1);
    expect((await snap(w, id)).game.round).toBe(2);
  });
  it('the same person pressing twice at once is one guess; two people opening a lobby at once make one game', async () => {
    const w = world();
    const { chat, people, id } = await lobby(w, 3);
    await press(w, chat, people[0]!, gameButtonData.begin(id));
    await press(w, chat, people[0]!, await option(w, id, 0));
    const o = await option(w, id, 1);
    const toasts = await Promise.all([press(w, chat, people[1]!, o), press(w, chat, people[1]!, o), press(w, chat, people[1]!, o)]);
    expect(toasts.map((r) => r.toast).sort()).toEqual([x.tAccepted, x.tTwice, x.tTwice].sort());
    const c2 = chatId();
    await Promise.all([w.g.open(c2, person(), 'en'), w.g.open(c2, person(), 'en')]);
    expect(await sql`select 1 from bot.group_games where chat_id = ${c2}`).toHaveLength(1);
  });
});

describe('ranking and ties', () => {
  const p = (userId: number, score: number) => ({ userId, name: `n${userId}`, score });
  it('equal scores share a place and the next place is skipped; places 1-3 with at least one right guess earn points', () => {
    expect(rank([p(1, 4), p(2, 4), p(3, 2), p(4, 2), p(5, 0)]).map((r) => [r.player.userId, r.place])).toEqual([[1, 1], [2, 1], [3, 3], [4, 3], [5, 5]]);
    expect(winners([p(1, 4), p(2, 4), p(3, 2), p(4, 2), p(5, 0)]).map((r) => r.player.userId)).toEqual([1, 2, 3, 4]);
    expect(winners([p(1, 3), p(2, 2), p(3, 1), p(4, 1)]).map((r) => [r.player.userId, r.place])).toEqual([[1, 1], [2, 2], [3, 3], [4, 3]]);
    expect(winners([p(1, 0), p(2, 0)])).toEqual([]);
    expect(winners([p(1, 2), p(2, 2), p(3, 2), p(4, 1)]).map((r) => r.player.userId)).toEqual([1, 2, 3]);   // 4th place is out
  });
  it('the reward day is the UTC day', () => { expect(rewardDay(new Date('2026-12-21T23:59:59Z'))).toBe('2026-12-21'); expect(rewardDay(new Date('2026-12-22T00:00:00Z'))).toBe('2026-12-22'); });

  it('a tie for first pays both 5; the next person is then place 3 and gets 1', async () => {
    const w = world();
    const { chat, people, id } = await lobby(w, 4);
    await press(w, chat, people[0]!, gameButtonData.begin(id));
    // who guesses right in each round (round r is about person r-1; round 5 about person 0): persons 0 and 1 end with 3, person 2 with 1, person 3 with 0
    const right: Record<number, number[]> = { 1: [1, 2], 2: [0], 3: [0, 1], 4: [0, 1], 5: [] };
    for (let r = 1; r <= 5; r++) {
      const s = await snap(w, id);
      const others = s.players.filter((q) => q.userId !== s.round!.aboutUser).map((q) => q.userId);
      await playRound(w, chat, id, Object.fromEntries(others.map((u) => [u, right[r]!.includes(people.findIndex((q) => q.id === u)) ? 0 : 3])));
      await w.g.tick(); advance(w, GROUP_GAME.resultSeconds + 1); await w.g.tick();
    }
    const s = await snap(w, id);
    expect(s.players.map((q) => q.score)).toEqual([3, 3, 1, 0]);
    expect(w.api.rewards.map((r) => [people.findIndex((q) => q.id === r.userId), r.place]).sort()).toEqual([[0, 1], [1, 1], [2, 3]]);
  });
});

describe('points: daily limits, idempotent payouts, retries', () => {
  /** plays a finished game where people[1] wins and people[2] is second (everyone else wrong) */
  async function finishedGame(w: World, chat: number, people: { id: number; name: string }[], id: string) {
    await press(w, chat, people[0]!, gameButtonData.begin(id));
    for (let r = 1; r <= 5; r++) {
      const s = await snap(w, id);
      const others = s.players.filter((q) => q.userId !== s.round!.aboutUser).map((q) => q.userId);
      await playRound(w, chat, id, Object.fromEntries(others.map((u) => [u, u === people[1]!.id || (u === people[2]!.id && r > 3) ? 0 : 3])));
      await w.g.tick(); advance(w, GROUP_GAME.resultSeconds + 1); await w.g.tick();
    }
  }
  const rows = (id: string) => sql<{ user_id: string; place: number; points: number; status: string }[]>`select user_id, place, points, status from bot.group_game_rewards where game_id = ${id} order by place, user_id`;

  it('one rewarded game per group per day: the second game of the day plays, ranks and pays nothing', async () => {
    const w = world();
    const first = await lobby(w, 3);
    await finishedGame(w, first.chat, first.people, first.id);
    expect(w.api.rewards).toHaveLength(2);
    // same group, later the same UTC day, other people: a new game is allowed but earns nothing
    const second = person(); const others = [person(), person()];
    await w.g.open(first.chat, second, 'en');
    const id2 = await gameOf(w, first.chat);
    expect(id2).not.toBe(first.id);
    for (const o of others) await press(w, first.chat, o, gameButtonData.join(id2));
    await finishedGame(w, first.chat, [second, ...others], id2);
    expect(w.api.rewards).toHaveLength(2);
    expect(await rows(id2)).toEqual([]);
    expect(lastShown(w, first.chat).text).toContain(x.noRewardGroup);
    // the next UTC day the group earns again
    advance(w, 24 * 3600);
    await w.g.open(first.chat, second, 'en');
    const id3 = await gameOf(w, first.chat);
    for (const o of others) await press(w, first.chat, o, gameButtonData.join(id3));
    await finishedGame(w, first.chat, [second, ...others], id3);
    expect((await rows(id3)).map((r) => [r.place, r.points])).toEqual([[1, 5], [2, 3]]);
  });

  it('one reward per person per day, whatever the group: the second group\'s winner gets nothing, the others still do', async () => {
    const w = world();
    const g1 = await lobby(w, 3);
    await finishedGame(w, g1.chat, g1.people, g1.id);
    const winner = g1.people[1]!;
    // another group, the winner plays again (and wins again) with two new people; the runner-up is someone new
    const chat2 = chatId(); const a = person(); const c = person();
    await w.g.open(chat2, a, 'en');
    const id2 = await gameOf(w, chat2);
    await press(w, chat2, winner, gameButtonData.join(id2)); await press(w, chat2, c, gameButtonData.join(id2));
    await finishedGame(w, chat2, [a, winner, c], id2);
    expect((await rows(id2)).map((r) => [Number(r.user_id), r.place])).toEqual([[c.id, 2]]);
    expect(w.api.rewards.filter((r) => r.gameId === id2).map((r) => r.userId)).toEqual([c.id]);
    expect(lastShown(w, chat2).text).toContain(`${winner.name}: already got a reward today`);
    expect(lastShown(w, chat2).text).toContain(`🥈 ${c.name} +3`);
  });

  it('a failed payout stays pending and is retried (same game + person: the API books it once); a refusal is final', async () => {
    const w = world();
    const l = await lobby(w, 3);
    w.api.failReward = 2;
    await finishedGame(w, l.chat, l.people, l.id);
    expect((await rows(l.id)).map((r) => r.status)).toEqual(['pending', 'pending']);
    expect(w.log.some((m) => m.includes('reward not booked yet'))).toBe(true);
    advance(w, 30); await w.g.tick();
    expect((await rows(l.id)).map((r) => r.status)).toEqual(['paid', 'paid']);
    const calls = w.api.rewards.length;
    advance(w, 600); await w.g.tick(); await w.g.tick();
    expect(w.api.rewards).toHaveLength(calls);                // paid rows are never sent again
    // a refusal (the ledger's own daily limit, a banned person) is final and not retried
    const w2 = world();
    const l2 = await lobby(w2, 3);
    w2.api.refuse.add(l2.people[1]!.id);
    await finishedGame(w2, l2.chat, l2.people, l2.id);
    expect((await rows(l2.id)).map((r) => r.status)).toEqual(['refused', 'paid']);
  });

  it('tells winners who have not opened the bot yet to open it, after their points are booked', async () => {
    const w = world();
    const l = await lobby(w, 3);
    w.api.noAccount.add(l.people[2]!.id);
    await finishedGame(w, l.chat, l.people, l.id);
    expect(lastShown(w, l.chat).text).toContain(ggFill(x.noAccount, { names: l.people[2]!.name }));
    expect(lastShown(w, l.chat).text).not.toContain(l.people[1]!.name + ': open the bot');
  });
});

describe('restart recovery and idle end', () => {
  it('a restart in the middle of a round loses nothing: a new engine over the same database finishes the round and the game', async () => {
    const w = world();
    const { chat, people, id } = await lobby(w, 3);
    await press(w, chat, people[0]!, gameButtonData.begin(id));
    await press(w, chat, people[0]!, await option(w, id, 0));
    await press(w, chat, people[1]!, await option(w, id, 0));
    // the process dies here; the next one has a new engine, the same Postgres and the same chat
    const g2 = createGroupGame({ store: pgGameStore(sql), api: w.api, tg: w.tg, botLink: `https://t.me/${USERNAME}`, now: () => w.clock.now, rand: () => 0 });
    const msgsBefore = shownIn(w, chat).length;
    advance(w, 31); await g2.tick();
    expect((await snap(w, id)).game.phase).toBe('result');
    expect(shownIn(w, chat)[1]!.text).toContain('Correct answer: red');   // the SAME round message is edited, nothing is duplicated
    expect(shownIn(w, chat)).toHaveLength(msgsBefore);
    advance(w, 5); await g2.tick();
    expect((await snap(w, id)).game.round).toBe(2);
    // and a screen that was never drawn (the process died before sending it) is drawn by the next tick
    await sql`update bot.group_game_rounds set message_id = null where game_id = ${id} and no = 2`;
    await sql`update bot.group_games set version = version + 1 where id = ${id}`;
    advance(w, 5); await g2.tick();
    expect(shownIn(w, chat).filter((m) => m.text.includes('2/5')).length).toBe(2);   // drawn again as a new message: it had no id to edit
    expect((await sql`select message_id from bot.group_game_rounds where game_id = ${id} and no = 2`)[0]!.message_id).not.toBeNull();
    expect((await press(w, chat, people[1]!, await option(w, id, 0))).toast).toBe(x.tMarked);
  });

  it('a lobby or a game with no press for 10 minutes ends without points', async () => {
    const w = world();
    const l1 = await lobby(w, 2);
    advance(w, 9 * 60); await w.g.tick();
    expect((await snap(w, l1.id)).game.state).toBe('lobby');
    advance(w, 61); await w.g.tick();
    expect((await snap(w, l1.id)).game.state).toBe('ended');
    expect(shownIn(w, l1.chat)[0]!.text).toContain(x.endedLobby);
    expect(shownIn(w, l1.chat)[0]!.buttons).toEqual([]);
    expect((await press(w, l1.chat, l1.people[1]!, gameButtonData.join(l1.id))).toast).toBe(x.tClosed);
    // a new game can be opened right away
    await w.g.open(l1.chat, l1.people[0]!, 'en');
    expect(await gameOf(w, l1.chat)).not.toBe(l1.id);

    const l2 = await lobby(w, 3);
    await press(w, l2.chat, l2.people[0]!, gameButtonData.begin(l2.id));
    await press(w, l2.chat, l2.people[0]!, await option(w, l2.id, 0));
    advance(w, 10 * 60 + 1); await w.g.tick();
    const s = await snap(w, l2.id);
    expect(s.game.state).toBe('ended');
    expect(lastShown(w, l2.chat).text).toContain(x.ended);
    expect(w.api.rewards).toEqual([]);
    expect(shownIn(w, l2.chat).find((m) => m.text.includes('1/5'))!.buttons).toEqual([]);   // the dead question has no buttons
    expect((await press(w, l2.chat, l2.people[1]!, gameButtonData.option(l2.id, 1, 0))).toast).toBe(x.tStale);
  });

  it('a press keeps a game alive: the 10 minutes count from the last press', async () => {
    const w = world();
    const { chat, people, id } = await lobby(w, 3);
    advance(w, 8 * 60);
    await press(w, chat, people[0]!, gameButtonData.begin(id));
    advance(w, 8 * 60); await w.g.tick();
    expect((await snap(w, id)).game.state).toBe('playing');
  });

  it('deletes the rows of games that finished more than 30 days ago', async () => {
    const w = world();
    const l = await lobby(w, 3);
    advance(w, 11 * 60); await w.g.tick();
    expect(await w.store.purge(w.clock.now)).toBe(0);
    expect(await w.store.purge(new Date(w.clock.now.getTime() + 31 * 86400_000))).toBeGreaterThanOrEqual(1);
    expect(await sql`select 1 from bot.group_game_players where game_id = ${l.id}`).toHaveLength(0);
  });
});

describe('through the bot', () => {
  const clock = { now: T0 };
  const api = new FakeGameApi();
  const h = setup({ groupGame: (tg) => createGroupGame({ store: pgGameStore(sql), api, tg, botLink: `https://t.me/${USERNAME}`, now: () => clock.now, rand: () => 0 }) });
  afterAll(() => h.sql.end());
  beforeEach(() => { h.tg.sent.length = 0; });
  const inChat = (chat: number, text: string, from = U) => ({ update_id: uid(), message: { message_id: 1, date: 1, chat: { id: chat, type: 'supergroup', title: 'Friends' }, from, text, entities: [{ type: 'bot_command', offset: 0, length: text.split(/\s/)[0]!.length }] } });
  const press1 = (chat: number, from: typeof U, data: string) => ({ update_id: uid(), callback_query: { id: `q${uid()}`, from, chat_instance: 'c', data, message: { message_id: 1001, date: 1, chat: { id: chat, type: 'supergroup', title: 'Friends' } } } });
  const shown = (chat: number) => [...h.tg.shown.entries()].filter(([k]) => k.startsWith(`${chat}:`)).map(([, v]) => v);

  it('private /qorbobo and ?start=qorbobo explain the game with numbered steps and offer the group picker', async () => {
    for (const text of ['/qorbobo', '/start qorbobo']) {
      h.tg.sent.length = 0;
      await h.deliver(msg(text));
      const s = h.tg.sent.at(-1)!;
      expect(s.text).toContain('1. 👥');
      expect(s.text).toContain('4. ▶️');
      expect(s.buttons![0]![0]).toMatchObject({ url: `https://t.me/${USERNAME}?startgroup=qorbobo` });
    }
  });

  it('/qorbobo in a group opens the lobby; so does the /start qorbobo Telegram sends when the bot is added with ?startgroup=qorbobo; a second one opens nothing new', async () => {
    const c1 = chatId();
    await h.deliver(inChat(c1, '/qorbobo'));
    expect(shown(c1)).toHaveLength(1);
    expect(shown(c1)[0]!.text).toContain(`1. ${U.first_name}`);
    expect(shown(c1)[0]!.buttons[0]!.map((b) => b.text)).toEqual([x.btnJoin, x.btnBegin]);
    await h.deliver(inChat(c1, '/qorbobo'));
    expect(shown(c1)).toHaveLength(1);
    expect(h.tg.sent.at(-1)!.text).toBe(x.alreadyOpen);
    const c2 = chatId();
    await h.deliver(inChat(c2, `/start@${USERNAME} qorbobo`));
    expect(shown(c2)).toHaveLength(1);
    expect(shown(c2)[0]!.text).toContain(x.title);
    // a plain /start in a group is still the pitch, not a game
    const c3 = chatId();
    await h.deliver(inChat(c3, '/start'));
    expect(shown(c3)).toHaveLength(0);
  });

  it('the buttons of the lobby reach the engine through the webhook and are answered with a toast', async () => {
    const chat = chatId();
    await h.deliver(inChat(chat, '/qorbobo'));
    const id = (await pgGameStore(sql).openGameOf(chat))!;
    const other = { id: uid(), is_bot: false, first_name: 'Vali', language_code: 'en' };
    h.tg.callbacks.length = 0;
    await h.deliver(press1(chat, other, gameButtonData.join(id)));
    expect(h.tg.callbacks.at(-1)!.text).toBe(x.tJoined);
    expect(shown(chat)[0]!.text).toContain('2. Vali');
    await h.deliver(press1(chat, other, gameButtonData.begin(id)));
    expect(h.tg.callbacks.at(-1)!.text).toBe(x.tWho);
    await h.deliver(press1(chat, U, 'gg:nonsense'));   // not a game button: still answered, the spinner stops
    expect(h.tg.callbacks.at(-1)!.text).toBeUndefined();
  });
});
