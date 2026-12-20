// Owner decision 81: the group game's state in Postgres (bot.group_games and its tables, migration 0056), so a deploy in the middle of a game loses nothing.
// Every method is ONE transaction that locks the game row; a transition (mark -> guess -> result -> next round) happens exactly once however many presses and sweeper ticks race.
// `now` is passed in (never read from the clock here) so tests move time; deadlines are stored as timestamps and compared in SQL against that `now`.
import type { Sql, TransactionSql } from 'postgres';
import { GROUP_GAME, GROUP_GAME_POINTS } from '@archajon/shared';
import type { Lang } from './i18n.js';

export type GameState = 'lobby' | 'playing' | 'finished' | 'ended';
export type Phase = 'mark' | 'guess' | 'result';
export interface Question { body: string; options: string[] }
export interface GameRow {
  id: string; chatId: number; lang: Lang; state: GameState; starterId: number; round: number; roundsTotal: number; phase: Phase | null; phaseDeadline: Date | null;
  messageId: number | null; finalMessageId: number | null; version: number; rendered: number; rewarded: boolean;
}
export interface PlayerRow { userId: number; name: string; score: number }
export interface RoundRow { no: number; aboutUser: number; question: Question; correct: number | null; skipped: boolean; messageId: number | null }
export interface RewardRow { userId: number; place: number; points: number; status: 'pending' | 'paid' | 'refused'; hasAccount: boolean | null; attempts: number }
export interface Snapshot { game: GameRow; players: PlayerRow[]; round: RoundRow | null; /** who has guessed in the current round (never what) */ guessed: number[]; /** every guess of the current round, for the result */ guesses: { userId: number; option: number }[]; rewards: RewardRow[] }
export interface PlannedRound { aboutUser: number; question: Question }

export type PressOutcome =
  | { k: 'stale' } | { k: 'notPlayer' } | { k: 'late' }
  | { k: 'wait'; name: string } | { k: 'marked' } | { k: 'own' } | { k: 'twice' } | { k: 'accepted'; closed: boolean };
export type AdvanceOutcome = { k: 'none' } | { k: 'next'; round: number } | { k: 'finished' };
export type BeginOutcome = 'ok' | 'closed' | 'few' | 'forbidden';

/** Players are ranked by score; equal scores share a place and the next place is skipped (4, 4, 2 -> 1, 1, 3). Later joiners rank after earlier ones only for display order. */
export function rank(players: readonly PlayerRow[]): { player: PlayerRow; place: number }[] {
  const sorted = [...players].sort((a, b) => b.score - a.score);
  return sorted.map((p, i) => ({ player: p, place: sorted.findIndex((q) => q.score === p.score) + 1 }));
}
/** The people who earn points: places 1 to 3 with at least one correct guess. */
export const winners = (players: readonly PlayerRow[]) => rank(players).filter((r) => r.place <= 3 && r.player.score >= 1);
/** The reward day: the UTC day (the ledger's earn limit counts the same day). */
export const rewardDay = (now: Date): string => now.toISOString().slice(0, 10);

type Tx = TransactionSql;
interface GameDb { id: string; chat_id: string; lang: string; state: GameState; starter_id: string; round: number; rounds_total: number; phase: Phase | null; phase_deadline: Date | null; message_id: string | null; final_message_id: string | null; version: number; rendered: number; rewarded: boolean }
const toGame = (r: GameDb): GameRow => ({
  id: r.id, chatId: Number(r.chat_id), lang: r.lang as Lang, state: r.state, starterId: Number(r.starter_id), round: r.round, roundsTotal: r.rounds_total, phase: r.phase, phaseDeadline: r.phase_deadline,
  messageId: r.message_id === null ? null : Number(r.message_id), finalMessageId: r.final_message_id === null ? null : Number(r.final_message_id), version: r.version, rendered: r.rendered, rewarded: r.rewarded,
});
const plus = (now: Date, seconds: number) => new Date(now.getTime() + seconds * 1000);

export interface GameStore {
  /** Opens a lobby for the group (the opener is the first player), or returns the game that is already open there. A game idle for 10 minutes is ended first. */
  open(chatId: number, starterId: number, starterName: string, lang: Lang, now: Date): Promise<{ game: GameRow; created: boolean }>;
  join(gameId: string, userId: number, name: string, now: Date): Promise<'joined' | 'already' | 'full' | 'closed'>;
  snapshot(gameId: string): Promise<Snapshot | null>;
  /** The id of the open game of a group, if any. */
  openGameOf(chatId: number): Promise<string | null>;
  begin(gameId: string, byUser: number, isAdmin: boolean, rounds: PlannedRound[], now: Date): Promise<BeginOutcome>;
  press(gameId: string, round: number, userId: number, option: number, now: Date): Promise<PressOutcome>;
  /** guess -> result when the 30 s are over (or everybody has guessed); mark -> result (skipped) when the chosen person never marked. */
  closeRound(gameId: string, now: Date): Promise<boolean>;
  /** result -> the next round, or the end of the game with its rewards claimed. */
  advance(gameId: string, now: Date): Promise<AdvanceOutcome>;
  /** Ends a lobby or a game nobody pressed anything in for 10 minutes. false = it was not idle. */
  endIfIdle(gameId: string, now: Date): Promise<boolean>;
  /** Game ids that need the sweeper: a deadline passed, idle, or a screen not shown yet. */
  due(now: Date): Promise<string[]>;
  setLobbyMessage(gameId: string, messageId: number): Promise<void>;
  setRoundMessage(gameId: string, no: number, messageId: number): Promise<void>;
  setFinalMessage(gameId: string, messageId: number): Promise<void>;
  markRendered(gameId: string, version: number): Promise<void>;
  pendingRewards(now: Date, limit: number, minAgeSeconds: number): Promise<{ gameId: string; userId: number; place: number; attempts: number }[]>;
  rewardResult(gameId: string, userId: number, result: { status: 'paid' | 'refused'; hasAccount: boolean } | { status: 'retry' }, now: Date): Promise<void>;
  /** Deletes the rows of games that finished more than `keepDays` ago. */
  purge(now: Date): Promise<number>;
}

export function pgGameStore(sql: Sql): GameStore {
  const lock = async (tx: Tx, gameId: string): Promise<GameDb | undefined> => (await tx<GameDb[]>`select * from bot.group_games where id = ${gameId} for update`)[0];
  const bump = (tx: Tx, gameId: string, now: Date, touch = false) => tx`
    update bot.group_games set version = version + 1, updated_at = ${now}, last_activity_at = case when ${touch} then ${now} else last_activity_at end where id = ${gameId}`;

  /** guess/mark -> result: scores one point to everybody who guessed what the chosen person marked. */
  async function toResult(tx: Tx, g: GameDb, now: Date, skipped: boolean): Promise<void> {
    if (skipped) await tx`update bot.group_game_rounds set skipped = true where game_id = ${g.id} and no = ${g.round}`;
    else {
      await tx`
        update bot.group_game_players p set score = score + 1 where p.game_id = ${g.id}
           and exists (select 1 from bot.group_game_guesses q join bot.group_game_rounds r on r.game_id = q.game_id and r.no = q.no
                        where q.game_id = ${g.id} and q.no = ${g.round} and q.user_id = p.user_id and q.option = r.correct)`;
    }
    await tx`update bot.group_games set phase = 'result', phase_deadline = ${plus(now, GROUP_GAME.resultSeconds)}, version = version + 1, updated_at = ${now} where id = ${g.id}`;
  }

  return {
    async open(chatId, starterId, starterName, lang, now) {
      return sql.begin(async (tx) => {
        // an open game nobody pressed anything in for 10 minutes makes room for the new one (the sweeper shows its "ended" note)
        await tx`update bot.group_games set state = 'ended', phase = null, phase_deadline = null, finished_at = ${now}, version = version + 1, updated_at = ${now}
                  where chat_id = ${chatId} and state in ('lobby','playing') and last_activity_at <= ${plus(now, -GROUP_GAME.idleMinutes * 60)}`;
        const ins = await tx<GameDb[]>`
          insert into bot.group_games(chat_id, lang, starter_id, version, last_activity_at, updated_at) values (${chatId}, ${lang}, ${starterId}, 1, ${now}, ${now})
          on conflict (chat_id) where state in ('lobby','playing') do nothing returning *`;
        if (ins[0]) {
          await tx`insert into bot.group_game_players(game_id, user_id, name) values (${ins[0].id}, ${starterId}, ${starterName})`;
          return { game: toGame(ins[0]), created: true };
        }
        const [cur] = await tx<GameDb[]>`select * from bot.group_games where chat_id = ${chatId} and state in ('lobby','playing')`;
        return { game: toGame(cur!), created: false };
      });
    },

    async join(gameId, userId, name, now) {
      return sql.begin(async (tx) => {
        const g = await lock(tx, gameId);
        if (!g || g.state !== 'lobby') return 'closed' as const;
        const [have] = await tx<{ user_id: string }[]>`select user_id from bot.group_game_players where game_id = ${gameId} and user_id = ${userId}`;
        if (have) return 'already' as const;
        const [cnt] = await tx<{ n: number }[]>`select count(*)::int as n from bot.group_game_players where game_id = ${gameId}`;
        const n = cnt!.n;
        if (n >= GROUP_GAME.maxPlayers) return 'full' as const;
        await tx`insert into bot.group_game_players(game_id, user_id, name) values (${gameId}, ${userId}, ${name})`;
        await bump(tx, gameId, now, true);
        return 'joined' as const;
      });
    },

    async snapshot(gameId) {
      const [g] = await sql<GameDb[]>`select * from bot.group_games where id = ${gameId}`;
      if (!g) return null;
      const [players, rounds, guesses, rewards] = await Promise.all([
        sql<{ user_id: string; name: string; score: number }[]>`select user_id, name, score from bot.group_game_players where game_id = ${gameId} order by joined_at, user_id`,
        sql<{ no: number; about_user: string; question: Question; correct: number | null; skipped: boolean; message_id: string | null }[]>`select no, about_user, question, correct, skipped, message_id from bot.group_game_rounds where game_id = ${gameId} and no = ${g.round}`,
        sql<{ user_id: string; option: number }[]>`select user_id, option from bot.group_game_guesses where game_id = ${gameId} and no = ${g.round} order by at`,
        sql<{ user_id: string; place: number; points: number; status: RewardRow['status']; has_account: boolean | null; attempts: number }[]>`select user_id, place, points, status, has_account, attempts from bot.group_game_rewards where game_id = ${gameId} order by place, user_id`,
      ]);
      const r = rounds[0];
      return {
        game: toGame(g),
        players: players.map((p) => ({ userId: Number(p.user_id), name: p.name, score: p.score })),
        round: r ? { no: r.no, aboutUser: Number(r.about_user), question: r.question, correct: r.correct, skipped: r.skipped, messageId: r.message_id === null ? null : Number(r.message_id) } : null,
        guessed: guesses.map((x) => Number(x.user_id)),
        guesses: guesses.map((x) => ({ userId: Number(x.user_id), option: x.option })),
        rewards: rewards.map((x) => ({ userId: Number(x.user_id), place: x.place, points: x.points, status: x.status, hasAccount: x.has_account, attempts: x.attempts })),
      };
    },

    async openGameOf(chatId) {
      const [r] = await sql<{ id: string }[]>`select id from bot.group_games where chat_id = ${chatId} and state in ('lobby','playing')`;
      return r?.id ?? null;
    },

    async begin(gameId, byUser, isAdmin, rounds, now) {
      return sql.begin(async (tx) => {
        const g = await lock(tx, gameId);
        if (!g || g.state !== 'lobby') return 'closed' as const;
        if (Number(g.starter_id) !== byUser && !isAdmin) return 'forbidden' as const;
        const players = await tx<{ user_id: string }[]>`select user_id from bot.group_game_players where game_id = ${gameId}`;
        if (players.length < GROUP_GAME.minPlayers) return 'few' as const;
        const ids = new Set(players.map((p) => Number(p.user_id)));
        if (rounds.length < 1 || rounds.length > GROUP_GAME.rounds || rounds.some((r) => !ids.has(r.aboutUser) || r.question.options.length !== 4)) return 'closed' as const;
        for (const [i, r] of rounds.entries()) {
          await tx`insert into bot.group_game_rounds(game_id, no, about_user, question) values (${gameId}, ${i + 1}, ${r.aboutUser}, ${tx.json(r.question as never)})`;
        }
        await tx`update bot.group_games set state = 'playing', round = 1, rounds_total = ${rounds.length}, phase = 'mark', phase_deadline = ${plus(now, GROUP_GAME.markSeconds)},
                   version = version + 1, updated_at = ${now}, last_activity_at = ${now} where id = ${gameId}`;
        return 'ok' as const;
      });
    },

    async press(gameId, round, userId, option, now) {
      return sql.begin(async (tx) => {
        const g = await lock(tx, gameId);
        if (!g || g.state !== 'playing' || g.round !== round || option < 0 || option > 3) return { k: 'stale' } as const;
        const [me] = await tx<{ name: string }[]>`select name from bot.group_game_players where game_id = ${gameId} and user_id = ${userId}`;
        if (!me) return { k: 'notPlayer' } as const;
        const [r] = await tx<{ about_user: string; correct: number | null }[]>`select about_user, correct from bot.group_game_rounds where game_id = ${gameId} and no = ${round}`;
        const about = Number(r!.about_user);
        if (g.phase === 'mark') {
          if (userId !== about) {
            const [a] = await tx<{ name: string }[]>`select name from bot.group_game_players where game_id = ${gameId} and user_id = ${about}`;
            return { k: 'wait', name: a?.name ?? '' } as const;
          }
          if (g.phase_deadline && g.phase_deadline <= now) return { k: 'late' } as const;
          await tx`update bot.group_game_rounds set correct = ${option} where game_id = ${gameId} and no = ${round}`;
          await tx`update bot.group_games set phase = 'guess', phase_deadline = ${plus(now, GROUP_GAME.guessSeconds)}, version = version + 1, updated_at = ${now}, last_activity_at = ${now} where id = ${gameId}`;
          return { k: 'marked' } as const;
        }
        if (g.phase !== 'guess' || (g.phase_deadline && g.phase_deadline <= now)) return { k: 'late' } as const;
        if (userId === about) return { k: 'own' } as const;
        const ins = await tx`insert into bot.group_game_guesses(game_id, no, user_id, option, at) values (${gameId}, ${round}, ${userId}, ${option}, ${now}) on conflict do nothing returning 1`;
        if (ins.length === 0) return { k: 'twice' } as const;
        await tx`update bot.group_games set last_activity_at = ${now} where id = ${gameId}`;
        // everybody but the chosen person has answered: no need to wait for the clock
        const [rest] = await tx<{ left: number }[]>`
          select count(*)::int as left from bot.group_game_players p where p.game_id = ${gameId} and p.user_id <> ${about}
             and not exists (select 1 from bot.group_game_guesses q where q.game_id = p.game_id and q.no = ${round} and q.user_id = p.user_id)`;
        if (rest!.left === 0) { await toResult(tx, g, now, false); return { k: 'accepted', closed: true } as const; }
        return { k: 'accepted', closed: false } as const;
      });
    },

    async closeRound(gameId, now) {
      return sql.begin(async (tx) => {
        const g = await lock(tx, gameId);
        if (!g || g.state !== 'playing' || !g.phase_deadline || g.phase_deadline > now) return false;
        if (g.phase === 'guess') { await toResult(tx, g, now, false); return true; }
        if (g.phase === 'mark') { await toResult(tx, g, now, true); return true; }
        return false;
      });
    },

    async advance(gameId, now) {
      return sql.begin(async (tx) => {
        const g = await lock(tx, gameId);
        if (!g || g.state !== 'playing' || g.phase !== 'result' || !g.phase_deadline || g.phase_deadline > now) return { k: 'none' } as const;
        if (g.round < g.rounds_total) {
          await tx`update bot.group_games set round = round + 1, phase = 'mark', phase_deadline = ${plus(now, GROUP_GAME.markSeconds)}, version = version + 1, updated_at = ${now} where id = ${gameId}`;
          return { k: 'next', round: g.round + 1 } as const;
        }
        // the end: ranking, then the rewards. One rewarded game per group per day, one reward per person per day (the table's unique keys are the last wall).
        const players = await tx<{ user_id: string; name: string; score: number }[]>`select user_id, name, score from bot.group_game_players where game_id = ${gameId}`;
        const top = winners(players.map((p) => ({ userId: Number(p.user_id), name: p.name, score: p.score })));
        const day = rewardDay(now);
        const [groupDone] = await tx`select 1 from bot.group_games where chat_id = ${g.chat_id} and reward_day = ${day}::date and rewarded`;
        let got = 0;
        if (!groupDone) {
          for (const w of top) {
            const r = await tx`insert into bot.group_game_rewards(game_id, user_id, day, place, points, updated_at) values (${gameId}, ${w.player.userId}, ${day}::date, ${w.place}, ${GROUP_GAME_POINTS[w.place as 1 | 2 | 3]}, ${now})
                               on conflict do nothing returning 1`;
            got += r.length;
          }
        }
        await tx`update bot.group_games set state = 'finished', phase = null, phase_deadline = null, finished_at = ${now}, version = version + 1, updated_at = ${now},
                   rewarded = ${got > 0}, reward_day = ${got > 0 ? day : null}::date where id = ${gameId}`;
        return { k: 'finished' } as const;
      });
    },

    async endIfIdle(gameId, now) {
      return sql.begin(async (tx) => {
        const g = await lock(tx, gameId);
        if (!g || (g.state !== 'lobby' && g.state !== 'playing')) return false;
        const [idle] = await tx`select 1 from bot.group_games where id = ${gameId} and last_activity_at <= ${plus(now, -GROUP_GAME.idleMinutes * 60)}`;
        if (!idle) return false;
        await tx`update bot.group_games set state = 'ended', phase = null, phase_deadline = null, finished_at = ${now}, version = version + 1, updated_at = ${now} where id = ${gameId}`;
        return true;
      });
    },

    async due(now) {
      const rows = await sql<{ id: string }[]>`
        select id from bot.group_games
         where (state = 'playing' and phase_deadline <= ${now})
            or (state in ('lobby','playing') and last_activity_at <= ${plus(now, -GROUP_GAME.idleMinutes * 60)})
            or (rendered < version and updated_at <= ${plus(now, -3)})`;
      return rows.map((r) => r.id);
    },

    async setLobbyMessage(gameId, messageId) { await sql`update bot.group_games set message_id = ${messageId} where id = ${gameId}`; },
    async setRoundMessage(gameId, no, messageId) { await sql`update bot.group_game_rounds set message_id = ${messageId} where game_id = ${gameId} and no = ${no}`; },
    async setFinalMessage(gameId, messageId) { await sql`update bot.group_games set final_message_id = ${messageId} where id = ${gameId}`; },
    async markRendered(gameId, version) { await sql`update bot.group_games set rendered = greatest(rendered, ${version}) where id = ${gameId}`; },

    async pendingRewards(now, limit, minAgeSeconds) {
      const rows = await sql<{ game_id: string; user_id: string; place: number; attempts: number }[]>`
        select game_id, user_id, place, attempts from bot.group_game_rewards where status = 'pending' and attempts < 50 and updated_at <= ${plus(now, -minAgeSeconds)} order by updated_at, place limit ${limit}`;
      return rows.map((r) => ({ gameId: r.game_id, userId: Number(r.user_id), place: r.place, attempts: r.attempts }));
    },
    async rewardResult(gameId, userId, result, now) {
      await sql.begin(async (tx) => {
        if (result.status === 'retry') await tx`update bot.group_game_rewards set attempts = attempts + 1, updated_at = ${now} where game_id = ${gameId} and user_id = ${userId} and status = 'pending'`;
        else {
          const r = await tx`update bot.group_game_rewards set status = ${result.status}, has_account = ${result.hasAccount}, attempts = attempts + 1, updated_at = ${now} where game_id = ${gameId} and user_id = ${userId} and status = 'pending' returning 1`;
          if (r.length) await bump(tx, gameId, now);   // the final screen shows who still has to open the bot
        }
      });
    },

    async purge(now) {
      const r = await sql`delete from bot.group_games where finished_at is not null and finished_at < ${plus(now, -GROUP_GAME.keepDays * 86400)} returning 1`;
      return r.length;
    },
  };
}
