// Owner decision 81: the group game "Kim yaxshi biladi". bot.ts hands the group's /qorbobo, `/start qorbobo` and the `gg:` buttons here.
// The state machine is in group-game-store.ts (Postgres, one transaction per move); this file is what people see: the screens (edited in place, one message per round),
// the answers to the presses (toasts), the sweeper (30 s guesses, 10 minutes idle, restart recovery) and the payout of the 5/3/1 points through the API's ledger door.
import { GROUP_GAME, gg, ggFill, type GroupGameTexts } from '@archajon/shared';
import { t, type Lang } from './i18n.js';
import { BlockedError, type Button, type GroupGameApi, type TelegramPort } from './ports.js';
import { rank, winners, type GameStore, type PlannedRound, type Snapshot } from './group-game-store.js';

export interface Person { id: number; name: string }
export interface GroupGameDeps {
  store: GameStore; api: GroupGameApi; tg: TelegramPort; botLink: string;
  now?: () => Date; rand?: () => number; log?: (m: string) => void;
  /** the sweeper's period (default 2 s) */
  tickMs?: number;
}
export interface GroupGame {
  /** /qorbobo or the bot's welcome in a new group: opens the lobby (or says that a game is already open there). */
  open(chatId: number, by: Person, lang: Lang): Promise<void>;
  /** A press of a `gg:` button. false = not a game button (the caller goes on); true = answered. */
  press(cb: { id: string; data: string; chatId: number; from: Person }): Promise<boolean>;
  /** One sweeper pass: deadlines, idle games, screens that failed to show, payouts. Safe to call from tests. */
  tick(): Promise<void>;
  start(): void;
  stop(): void;
}

const MEDALS = ['🥇', '🥈', '🥉'];
const OPTION_MAX = 60;
const CB = /^gg:(j|b):([0-9a-f-]{36})$|^gg:r:([0-9a-f-]{36}):(\d{1,2}):([0-3])$/;
export const gameButtonData = { join: (id: string) => `gg:j:${id}`, begin: (id: string) => `gg:b:${id}`, option: (id: string, round: number, i: number) => `gg:r:${id}:${round}:${i}` };

const cut = (s: string, n: number) => ([...s].length > n ? `${[...s].slice(0, n - 1).join('')}…` : s);
const names = (list: string[]) => list.join(', ');

/** Every screen as a plain function of the stored game: the sweeper can draw any of them again after a restart. */
export function screens(snap: Snapshot, botLink: string) {
  const g = snap.game;
  const l = g.lang;
  const x = gg(l);
  const nameOf = (id: number) => snap.players.find((p) => p.userId === id)?.name ?? '';
  const view = (text: string, buttons: Button[][] = []) => ({ text, buttons });

  function lobby() {
    const n = snap.players.length;
    const list = snap.players.map((p, i) => `${i + 1}. ${p.name}`).join('\n');
    const ready = n >= GROUP_GAME.minPlayers;
    const foot = ready ? x.canStart : ggFill(x.needMore, { n: GROUP_GAME.minPlayers - n });
    return view(`${x.title}\n\n${x.rule}\n\n${ggFill(x.players, { n })}\n${list}\n\n${foot}`,
      [[{ text: x.btnJoin, callbackData: gameButtonData.join(g.id) }, { text: x.btnBegin, callbackData: gameButtonData.begin(g.id), ...(ready ? { style: 'success' as const } : {}) }]]);
  }
  const started = () => view(ggFill(x.started, { r: g.roundsTotal, n: snap.players.length }));

  function round() {
    const r = snap.round!;
    const q = r.question;
    const who = nameOf(r.aboutUser);
    const head = `${ggFill(x.roundHead, { n: r.no, total: g.roundsTotal, name: who })}\n\n${q.body}`;
    if (g.phase === 'result') {
      if (r.skipped || r.correct === null) return view(`${head}\n\n${ggFill(x.resSkipped, { name: who })}`);
      const right = new Set(snap.guesses.filter((u) => u.option === r.correct).map((u) => u.userId));
      const found = snap.players.filter((p) => right.has(p.userId)).map((p) => p.name);
      return view(`${head}\n\n${ggFill(x.resCorrect, { answer: q.options[r.correct]! })}\n${found.length ? ggFill(x.resFound, { names: names(found) }) : x.resNone}`);
    }
    const ask = g.phase === 'mark' ? ggFill(x.markAsk, { name: who }) : ggFill(x.guessAsk, { name: who, s: GROUP_GAME.guessSeconds });
    // the same four buttons in both steps: nobody can tell from the keyboard that the secret mark was made
    return view(`${head}\n\n${ask}`, q.options.map((o, i): Button[] => [{ text: cut(o, OPTION_MAX), callbackData: gameButtonData.option(g.id, r.no, i) }]));
  }

  function final() {
    if (g.state === 'ended') return view(`${x.title}\n\n${g.round === 0 ? x.endedLobby : x.ended}`);
    const ranked = rank(snap.players);
    const lines = ranked.map(({ player, place }) => `${place <= 3 ? MEDALS[place - 1] : `${place}.`} ${player.name} — ✅ ${player.score}`);
    const parts = [`${x.finalTitle}\n\n${lines.join('\n')}`];
    const win = winners(snap.players);
    if (win.length === 0) parts.push(x.noScorers);
    else if (snap.rewards.length > 0) {
      const byUser = new Map(snap.rewards.map((r) => [r.userId, r]));
      parts.push(`${x.rewardsTitle}\n${win.filter((w) => byUser.has(w.player.userId)).map((w) => `${MEDALS[w.place - 1]} ${w.player.name} +${byUser.get(w.player.userId)!.points}`).join('\n')}`);
      const limited = win.filter((w) => !byUser.has(w.player.userId)).map((w) => w.player.name);
      if (limited.length) parts.push(ggFill(x.noRewardPerson, { names: names(limited) }));
      const open = win.filter((w) => byUser.get(w.player.userId)?.hasAccount === false).map((w) => w.player.name);
      if (open.length) parts.push(ggFill(x.noAccount, { names: names(open) }));
    } else parts.push(x.noRewardGroup);
    return view(parts.join('\n\n'), [[{ text: t(l, 'btnMakeTree'), url: botLink, style: 'success' }]]);
  }
  return { lobby, started, round, final };
}

export function createGroupGame(d: GroupGameDeps): GroupGame {
  const now = d.now ?? (() => new Date());
  const rand = d.rand ?? Math.random;
  const log = d.log ?? (() => {});
  const { store, tg } = d;
  // one screen is drawn at a time per game (a press and the sweeper must not both send "the same new message")
  const chains = new Map<string, Promise<void>>();
  const serial = (id: string, job: () => Promise<void>): Promise<void> => {
    const run = (chains.get(id) ?? Promise.resolve()).then(job, job);
    const tail = run.catch(() => {});
    chains.set(id, tail);
    void tail.then(() => { if (chains.get(id) === tail) chains.delete(id); });
    return run;
  };
  const toast = async (cbId: string, text?: string) => { try { await tg.answerCallbackQuery(cbId, text); } catch (e) { if (e instanceof BlockedError) return; log(`answerCallback failed: ${e instanceof Error ? e.name : 'unknown'}`); } };

  /** Sends the message (a new one when none was sent yet, or when Telegram refuses the edit) and returns its id. */
  async function showMessage(chatId: number, current: number | null, v: { text: string; buttons: Button[][] }): Promise<number | null> {
    if (current !== null && (await tg.editMessage(chatId, current, v.text, v.buttons, false))) return current;
    const buttons = v.buttons.length ? v.buttons : undefined;
    if (!tg.sendMessageWithId) { await tg.sendMessage(chatId, v.text, buttons); return current; }   // only a test transport lacks it: the message cannot be edited later
    return tg.sendMessageWithId(chatId, v.text, buttons);
  }

  /** Draws whatever the stored game says must be on screen now. Idempotent: a failure leaves `rendered < version` and the sweeper tries again. */
  function render(gameId: string): Promise<void> {
    return serial(gameId, async () => {
      const snap = await store.snapshot(gameId);
      if (!snap || snap.game.rendered >= snap.game.version) return;
      const g = snap.game;
      const s = screens(snap, d.botLink);
      try {
        if (g.state === 'lobby') {
          const id = await showMessage(g.chatId, g.messageId, s.lobby());
          if (id !== null && id !== g.messageId) await store.setLobbyMessage(gameId, id);
        } else if (g.state === 'playing' && snap.round) {
          if (snap.round.no === 1 && g.messageId !== null && snap.round.messageId === null) await tg.editMessage(g.chatId, g.messageId, s.started().text, [], false).catch(() => false);   // the lobby becomes a short note, its buttons go
          const id = await showMessage(g.chatId, snap.round.messageId, s.round());
          if (id !== null && id !== snap.round.messageId) await store.setRoundMessage(gameId, snap.round.no, id);
        } else if (g.state === 'ended' && g.round === 0) {
          await showMessage(g.chatId, g.messageId, s.final());   // a lobby nobody started: the lobby message itself becomes the note
        } else if (g.state === 'finished' || g.state === 'ended') {
          if (g.state === 'ended' && snap.round?.messageId != null) await tg.editButtons(g.chatId, snap.round.messageId, []).catch(() => {});
          const id = await showMessage(g.chatId, g.finalMessageId, s.final());
          if (id !== null && id !== g.finalMessageId) await store.setFinalMessage(gameId, id);
        }
        await store.markRendered(gameId, g.version);
      } catch (e) {
        if (e instanceof BlockedError) { await store.markRendered(gameId, g.version); return; }   // the bot was removed from the group: nothing more to show
        log(`render failed for a game: ${e instanceof Error ? e.name : 'unknown'}`);
      }
    });
  }

  /** Books the claimed points through the API's ledger door. `minAgeSeconds` 0 = right after a game ended; the sweeper retries what is older than 20 s. */
  async function payRewards(minAgeSeconds = 20): Promise<void> {
    for (const r of await store.pendingRewards(now(), 20, minAgeSeconds)) {
      try {
        const res = await d.api.reward(r.gameId, r.userId, r.place as 1 | 2 | 3);
        await store.rewardResult(r.gameId, r.userId, { status: res.status === 'refused' ? 'refused' : 'paid', hasAccount: res.hasAccount }, now());
      } catch (e) {
        await store.rewardResult(r.gameId, r.userId, { status: 'retry' }, now());
        log(`reward not booked yet (attempt ${r.attempts + 1}): ${e instanceof Error ? e.name : 'unknown'}`);
      }
    }
  }

  /** One game's pending moves: idle end, the 30 s / 120 s deadlines, the 4 s pause after a result, then the screen. */
  async function step(gameId: string): Promise<void> {
    if (await store.endIfIdle(gameId, now())) return void (await render(gameId));
    await store.closeRound(gameId, now());
    const adv = await store.advance(gameId, now());
    if (adv.k === 'finished') await payRewards(0);   // the points first: the ranking then already says who has to open the bot
    await render(gameId);   // also draws a screen that failed to show earlier
  }

  let timer: NodeJS.Timeout | undefined;
  let ticks = 0;
  let busy = false;
  const self: GroupGame = {
    async open(chatId, by, lang) {
      const { game, created } = await store.open(chatId, by.id, by.name, lang, now());
      if (created) return void (await render(game.id));
      const x = gg(game.lang);
      await tg.sendMessage(chatId, game.state === 'lobby' ? x.alreadyOpen : x.alreadyPlaying).catch((e) => { if (!(e instanceof BlockedError)) throw e; });
    },

    async press(cb) {
      const m = CB.exec(cb.data);
      if (!m) return false;
      const gameId = (m[2] ?? m[3])!;
      const snap0 = await store.snapshot(gameId);
      // a button of a game that was deleted, or of another group's game: nothing to do but stop the spinner
      if (!snap0 || snap0.game.chatId !== cb.chatId) { await toast(cb.id); return true; }
      const x: GroupGameTexts = gg(snap0.game.lang);
      const stale = () => toast(cb.id, x.tStale);

      if (m[1] === 'j') {
        const r = await store.join(gameId, cb.from.id, cb.from.name, now());
        if (r === 'joined') { await toast(cb.id, x.tJoined); await render(gameId); }
        else await toast(cb.id, r === 'already' ? x.tAlready : r === 'full' ? x.tFull : x.tClosed);
        return true;
      }

      if (m[1] === 'b') {
        if (snap0.game.state !== 'lobby') { await toast(cb.id, x.tClosed); return true; }
        const isStarter = snap0.game.starterId === cb.from.id;
        const isAdmin = isStarter || (tg.isChatAdmin ? await tg.isChatAdmin(cb.chatId, cb.from.id).catch(() => false) : false);
        if (!isAdmin) { await toast(cb.id, x.tWho); return true; }
        if (snap0.players.length < GROUP_GAME.minPlayers) { await toast(cb.id, ggFill(x.tNeed, { n: GROUP_GAME.minPlayers })); return true; }
        // 5 rounds, each about another person; with fewer than 5 players the order comes round again
        const order = [...snap0.players].map((p) => ({ p, k: rand() })).sort((a, b) => a.k - b.k).map((o) => o.p.userId);
        const about = Array.from({ length: GROUP_GAME.rounds }, (_, i) => order[i % order.length]!);
        let plan: PlannedRound[];
        try {
          const qs = await d.api.questions(snap0.game.lang, about);
          plan = about.map((aboutUser, i) => ({ aboutUser, question: { body: qs[i]!.body, options: qs[i]!.options } }));
        } catch (e) {
          log(`questions not loaded: ${e instanceof Error ? e.name : 'unknown'}`);
          await toast(cb.id, x.tNoQuestions);
          return true;
        }
        const r = await store.begin(gameId, cb.from.id, isAdmin, plan, now());
        if (r === 'ok') { await toast(cb.id); await render(gameId); }
        else await toast(cb.id, r === 'forbidden' ? x.tWho : r === 'few' ? ggFill(x.tNeed, { n: GROUP_GAME.minPlayers }) : x.tClosed);
        return true;
      }

      // an option button: gg:r:<game>:<round>:<option>
      const r = await store.press(gameId, Number(m[4]), cb.from.id, Number(m[5]), now());
      switch (r.k) {
        case 'stale': await stale(); break;
        case 'notPlayer': await toast(cb.id, x.tNotPlayer); break;
        case 'late': await toast(cb.id, x.tLate); break;
        case 'wait': await toast(cb.id, ggFill(x.tWait, { name: r.name })); break;
        case 'own': await toast(cb.id, x.tOwn); break;
        case 'twice': await toast(cb.id, x.tTwice); break;
        case 'marked': await toast(cb.id, x.tMarked); await render(gameId); break;
        case 'accepted': await toast(cb.id, x.tAccepted); if (r.closed) await render(gameId); break;
      }
      return true;
    },

    async tick() {
      if (busy) return;
      busy = true;
      try {
        for (const id of await store.due(now())) {
          try { await step(id); } catch (e) { log(`game step failed: ${e instanceof Error ? e.name : 'unknown'}`); }
        }
        // a game is also "due" the moment its 4 s result pause is over; the query above sees that through phase_deadline
        await payRewards().catch((e) => log(`payouts failed: ${e instanceof Error ? e.name : 'unknown'}`));
        if (++ticks % 1800 === 0) await store.purge(now()).catch(() => 0);
      } finally { busy = false; }
    },
    start() {
      if (timer) return;
      timer = setInterval(() => { void self.tick(); }, d.tickMs ?? 2000);
      timer.unref();
      void self.tick();   // a restart in the middle of a game: whatever was due is done now
    },
    stop() { if (timer) clearInterval(timer); timer = undefined; },
  };
  return self;
}

