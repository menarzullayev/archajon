import '../styles/lazy.css';
import { CheckCircle, Clock, Gift } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { unwrap } from '../api/client.ts';
import { ApiFailure, errorView } from '../api/errors.ts';
import { dailyQuery, referralsQuery, useDaily, useMyTree } from '../api/hooks.ts';
import { api } from '../api/index.ts';
import { LEVEL_KEYS } from '../flows/levels.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Key } from '../i18n/translate.ts';
import { POINT_EARN } from '@archajon/shared/prices';
import { haptic } from '../telegram/index.ts';
import { sfx } from '../audio/sfx.ts';
import { Authed, Back, Q } from '../ui/Authed.tsx';
import { Button } from '../ui/Button.tsx';
import { Chip } from '../ui/Chip.tsx';
import { BarProgress } from '../ui/Progress.tsx';
import { Screen } from '../ui/Screen.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { ShareSheet } from '../ui/ShareSheetLazy.tsx';
import { useToast } from '../ui/Toast.tsx';

type Daily = NonNullable<ReturnType<typeof useDaily>['data']>;
type DailyTask = Daily['tasks'][number];
type TaskCode = DailyTask['code'];
/** One friend's tree from the friends board. `answered`: the caller already answered its questions. */
type FriendTree = { treeId: string; ownerName: string; answered: boolean };

const TASK_KEYS: Record<TaskCode, Key> = {
  guess_1: 'uiTaskGuess1', guess_3: 'uiTaskGuess3', friend_guessed: 'uiTaskFriendGuessed',
  friends_guessed_3: 'uiTaskFriendsGuessed3', wish_1: 'uiTaskWish1', high_score: 'uiTaskHighScore',
};
/** "Qanday bajaraman?": how to do each task. */
const TASK_HINT: Record<TaskCode, Key> = {
  guess_1: 'uiTaskHintFriendTree', guess_3: 'uiTaskHintFriendTree', high_score: 'uiTaskHintFriendTree', wish_1: 'uiTaskHintWish',
  friend_guessed: 'uiTaskHintInvite', friends_guessed_3: 'uiTaskHintInvite',
};
/** The tasks that are done on a friend's tree (answering its questions). */
const FRIEND_TREE_TASKS: ReadonlySet<TaskCode> = new Set(['guess_1', 'guess_3', 'high_score']);
/** The tasks that need a friend to answer our tree. */
const MY_TREE_TASKS: ReadonlySet<TaskCode> = new Set(['friend_guessed', 'friends_guessed_3']);

const friendsQuery = () => ({
  queryKey: ['tasks', 'friend-trees'] as const,
  queryFn: async (): Promise<FriendTree[]> => (await unwrap(api.GET('/v1/leaderboard', { params: { query: { scope: 'friends' } } }))).entries
    .filter((e) => !e.isMe)
    .map((e) => ({ treeId: e.treeId, ownerName: e.ownerName, answered: e.answered === true })),
});

/** The daily gift and the three tasks. Every claim is a server call: the server re-reads the events and the day, the screen only shows the answer. */
function useClaims() {
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  /** Tasks claimed in this visit stay in their place as "✓ Olindi", so the list does not jump under the finger. */
  const [justClaimed, setJustClaimed] = useState<ReadonlySet<TaskCode>>(() => new Set());
  const done = async () => { await Promise.all([qc.invalidateQueries({ queryKey: ['daily'] }), qc.invalidateQueries({ queryKey: ['me', 'balance'] })]); };
  const fail = (e: unknown) => {
    // the claim is already booked (a second tap or another device): nothing to tell, just show the truth
    if (e instanceof ApiFailure && e.code === 'AJ_ALREADY_CLAIMED') { void done(); return; }
    haptic.notify('error'); toast(t(errorView(e).body), 'error'); void qc.invalidateQueries({ queryKey: ['daily'] });
  };
  // a ref, not isPending: two taps in the same frame both see isPending=false, and the second would only earn an "already claimed" error
  const lock = useRef(false);
  const gift = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/me/daily/gift')),
    onSuccess: async (r) => { haptic.notify('success'); sfx.claim(); toast(t(r.paid ? 'uiDailyGot' : 'uiDailyPending', { n: r.points, streak: r.streak }), 'success'); await done(); },
    onError: fail,
    onSettled: () => { lock.current = false; },
  });
  const task = useMutation({
    mutationFn: (code: TaskCode) => unwrap(api.POST('/v1/me/daily/tasks/claim', { body: { code } })),
    onSuccess: async (r, code) => {
      haptic.notify('success');
      sfx.task();
      setJustClaimed((s) => new Set(s).add(code));
      toast(r.paid ? t('uiTaskPaidToast', { n: r.points }) : t('uiDailyPending'), 'success');
      await done();
    },
    onError: fail,
    onSettled: () => { lock.current = false; },
  });
  const once = (go: () => void) => { if (lock.current) return; lock.current = true; go(); };
  return {
    gift: { pending: gift.isPending, claim: () => once(() => gift.mutate()) },
    task: { pending: task.isPending, variables: task.variables, claim: (c: TaskCode) => once(() => task.mutate(c)), justClaimed },
  };
}

/** The daily gift and its streak. Claimable: the one gold button. Claimed: a compact row with a "✓ Olingan" badge. */
function GiftCard({ d, claim }: { d: Daily; claim: ReturnType<typeof useClaims>['gift'] }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const g = d.gift;
  const next = g.milestones.find((m) => m.days > g.streak);
  if (g.claimed) {
    return (
      <section data-name="tasks.gift-card" className="glass-panel page-in flex items-center gap-3 p-3" data-testid="daily-gift" data-state="claimed">
        <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-success/15 text-success"><CheckCircle size={22} weight="duotone" /></span>
        <div className="min-w-0 flex-1">
          <h2 data-name="tasks.gift-title" className="m-0 text-h4">{t('uiDailyGift')}</h2>
          <p data-name="tasks.gift-streak" className="m-0 text-sm text-muted">{t('uiDailyStreak', { n: g.streak })}</p>
        </div>
        <Chip name="tasks.gift-done-badge" icon="check" tone="success">{t('uiDailyGiftBadge')}</Chip>
      </section>
    );
  }
  return (
    <section data-name="tasks.gift-card" className="glass-panel gift-glow page-in flex flex-col gap-3 p-4" data-testid="daily-gift" data-state="open">
      <div className="flex items-center gap-3">
        <span aria-hidden data-name="tasks.gift-icon" className="gold-disc flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-accent-text"><Gift size={32} weight="duotone" /></span>
        <div className="min-w-0 flex-1">
          <h2 data-name="tasks.gift-title" className="m-0 text-h4">{t('uiDailyGift')}</h2>
          <p data-name="tasks.gift-streak" className="m-0 text-muted">{t('uiDailyStreak', { n: g.streak })}</p>
        </div>
        <Chip name="tasks.gift-chip" icon="bolt" tone="gold">{t('uiTaskGot', { n: g.points })}</Chip>
      </div>
      {next && <p data-name="tasks.gift-next" className="m-0 text-muted">{t('uiDailyNextBonus', { days: next.days, bonus: next.bonus })}</p>}
      {g.needsTree ? (
        <><p data-name="tasks.gift-need-tree" className="m-0 text-muted">{t('uiDailyNeedTree')}</p><Button name="tasks.gift-make-button" variant="accent" trailing="arrowRight" onClick={() => navigate('/create')}>{t('uiDailyMake')}</Button></>
      ) : (
        <Button name="tasks.gift-claim-button" variant="accent" icon="sparkles" disabled={!g.claimable || claim.pending} busy={claim.pending} onClick={claim.claim}>{t('uiDailyGiftClaim')}</Button>
      )}
    </section>
  );
}

/** One task. Ready tasks show the claim button; a claimed task shows "✓ Olindi" in place; open tasks show how to do them. */
function TaskRow({ x, i, claim, friends, actions }: {
  x: DailyTask; i: number; claim: ReturnType<typeof useClaims>['task'];
  friends: FriendTree[]; actions: { showFriends: () => void; share: () => void; invite: () => void };
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const busy = claim.pending && claim.variables === x.code;
  const claimedHere = claim.justClaimed.has(x.code);
  const claimed = x.state === 'claimed';
  const answerable = friends.filter((f) => !f.answered);
  return (
    <li className="page-in list-none" style={{ animationDelay: `${Math.min(i, 6) * 60}ms` }} data-testid={`task-${x.code}`} data-state={claimedHere ? 'claimed' : x.state}>
      <div data-name="tasks.task" className="glass-panel flex flex-col gap-2 p-3">
        <div className="flex items-start gap-3">
          <span aria-hidden className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${claimed ? 'bg-success/15 text-success' : 'gold-disc text-accent-text'}`}>
            {claimed ? <CheckCircle data-name="tasks.task-done-icon" size={22} weight="duotone" /> : <Clock data-name="tasks.task-open-icon" size={22} weight="duotone" />}
          </span>
          <span data-name="tasks.task-title" className="min-w-0 flex-1 pt-1 font-semibold">{t(TASK_KEYS[x.code])}</span>
          <span data-name="tasks.task-progress" className="shrink-0 pt-1 font-heading font-bold text-muted tabular-nums">{x.progress}/{x.target}</span>
        </div>
        <BarProgress name="tasks.task-bar" value={x.progress} max={x.target} label={t(TASK_KEYS[x.code])} />
        {x.state === 'claimable' && !claimedHere && <Button name="tasks.task-claim-button" variant="ghost" icon="bolt" className="glass-chip !text-accent-text" disabled={claim.pending} busy={busy} onClick={() => claim.claim(x.code)}>{t('uiTaskClaim', { n: x.points })}</Button>}
        {claimedHere && <Button name="tasks.task-claimed-button" variant="ghost" icon="check" className="glass-chip !text-success" disabled>{t('uiTaskClaimed')}</Button>}
        {!claimed && (
          <div data-name="tasks.task-how" className="flex flex-col gap-2 border-t border-line pt-2">
            <p className="m-0 text-sm font-semibold">{t('uiTaskHowTitle')}</p>
            <p data-name="tasks.task-hint" className="m-0 text-sm text-muted">{t(TASK_HINT[x.code])}</p>
            {FRIEND_TREE_TASKS.has(x.code) && (answerable.length > 0 ? (
              <Button name="tasks.task-friends-button" variant="ghost" icon="globe" className="glass-chip self-start" onClick={actions.showFriends}>{t('uiTaskOpenBoard')}</Button>
            ) : (
              <NoFriendTrees actions={actions} />
            ))}
            {x.code === 'wish_1' && (friends.length > 0 ? (
              <Button name="tasks.task-letter-button" variant="ghost" icon="mail" className="glass-chip self-start" onClick={() => navigate(`/letter/new/${friends[0]!.treeId}`)}>{t('uiTaskWriteLetter')}</Button>
            ) : (
              <NoFriendTrees actions={actions} />
            ))}
            {MY_TREE_TASKS.has(x.code) && <Button name="tasks.task-share-button" variant="ghost" icon="share" className="glass-chip self-start" onClick={actions.share}>{t('uiTaskShareTree')}</Button>}
          </div>
        )}
      </div>
    </li>
  );
}

/** The state when the caller has no friend tree to answer: said in words, with the two ways out (no dead 0/1 progress). */
function NoFriendTrees({ actions }: { actions: { showFriends?: () => void; invite: () => void } }) {
  const { t } = useI18n();
  return (
    <div data-name="tasks.no-friend-trees" className="flex flex-col gap-2">
      <p data-name="tasks.no-friend-trees-text" className="m-0 text-sm text-muted">{t('uiTaskNoFriendTrees')}</p>
      <div className="flex flex-wrap gap-2">
        {actions.showFriends && <Button name="tasks.no-friend-trees-list" variant="ghost" icon="globe" className="glass-chip" onClick={actions.showFriends}>{t('uiTaskOpenBoard')}</Button>}
        <Button name="tasks.no-friend-trees-invite" variant="ghost" icon="share" className="glass-chip" onClick={actions.invite}>{t('uiTasksInvite')}</Button>
      </div>
    </div>
  );
}

/** The friends' trees the caller can still answer: each opens the questions directly. */
function FriendTrees({ friends, invite }: { friends: FriendTree[]; invite: () => void }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const answerable = friends.filter((f) => !f.answered);
  return (
    <section data-name="tasks.friend-trees" className="flex w-full flex-col gap-2 text-start" data-testid="friend-trees">
      <h2 data-name="tasks.friend-trees-title" className="mt-3 text-h4">{t('uiTaskFriendTreesTitle')}</h2>
      {answerable.length === 0 ? <NoFriendTrees actions={{ invite }} /> : (
        <ul data-name="tasks.friend-trees-list" className="m-0 flex flex-col gap-2 p-0">
          {answerable.map((f) => (
            <li key={f.treeId} className="list-none">
              <Button name="tasks.friend-tree-button" variant="ghost" icon="sparkles" className="glass-chip w-full justify-start" onClick={() => navigate(`/g/${f.treeId}`)}>{f.ownerName}</Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const LEVEL_ORDER = ['plain', 'silver', 'gold', 'diamond'] as const;

/** Referral numbers: counts only, never a name. The counts are big gold numbers on glass tiles. */
function Referrals({ onInvite }: { onInvite: (() => void) | undefined }) {
  const { t } = useI18n();
  const q = useQuery({ ...referralsQuery(api) });
  return (
    <section data-name="tasks.referrals" className="flex w-full flex-col gap-2 text-start" aria-labelledby="ref-title" data-testid="referrals">
      <h2 id="ref-title" data-name="tasks.referrals-title" className="mt-3 text-h4">{t('uiRefTitle')}</h2>
      {onInvite && <Button name="tasks.invite-button" variant="accent" icon="share" onClick={onInvite}>{t('uiTasksInvite')}</Button>}
      <p data-name="tasks.invite-reward" className="m-0 text-sm text-muted">{t('uiRefInviteReward', { n: POINT_EARN.referral })}</p>
      <Q q={q} rows={2}>{(r) => (
        <>
          <ul data-name="tasks.referral-counts" className="m-0 grid grid-cols-3 gap-2 p-0">
            {([['uiRefOpened', r.opened], ['uiRefJoined', r.joined], ['uiRefGuessed', r.guessed]] as const).map(([k, n]) => (
              <li key={k} className="list-none"><div data-name="tasks.referral-count" className="glass-panel flex h-full flex-col items-center gap-1 p-2 text-center"><span data-name="tasks.referral-count-number" className="font-heading text-h3 font-black leading-none text-accent-text tabular-nums">{n}</span><span data-name="tasks.referral-count-label" className="text-sm text-muted">{t(k)}</span></div></li>
            ))}
          </ul>
          <div data-name="tasks.referral-levels" className="glass-panel flex flex-col gap-2 p-3">
            <p data-name="tasks.referral-levels-title" className="m-0 font-semibold">{t('uiRefLevels')}</p>
            <div className="flex flex-wrap gap-2">{LEVEL_ORDER.map((l) => <span key={l} data-name="tasks.referral-level-chip" className="glass-chip inline-flex min-h-8 items-center rounded-full px-3 text-sm font-semibold">{t(LEVEL_KEYS[l])}: {r.treeLevels[l]}</span>)}</div>
          </div>
          <div data-name="tasks.referral-rewards" className="glass-panel p-3">{r.rewards ? <p data-name="tasks.referral-rewards-text" className="m-0">{t('uiRefRewards')}: <b data-name="tasks.referral-rewards-points" className="font-heading font-black text-accent-text tabular-nums">{r.rewards.points}</b></p> : <p data-name="tasks.referral-rewards-none" className="m-0 text-muted">{t('uiRefNoRewards')}</p>}</div>
          <p data-name="tasks.referrals-note" className="m-0 text-sm text-muted">{t('uiRefNote')}</p>
        </>
      )}</Q>
    </section>
  );
}

function Body() {
  const { t } = useI18n();
  const q = useQuery({ ...dailyQuery(api) });
  const friends = useQuery(friendsQuery());
  const tree = useMyTree(true);
  const claims = useClaims();
  const [sharing, setSharing] = useState(false);
  const [showFriends, setShowFriends] = useState(false);
  const friendList = friends.data ?? [];
  const actions = { showFriends: () => setShowFriends(true), share: () => setSharing(true), invite: () => setSharing(true) };
  return (
    <Screen name="tasks" title={t('uiTasksTitle')} hint={t('uiTasksNote')}>
      <Q q={q} rows={4}>{(d) => {
        const ready = d.tasks.filter((x) => x.state === 'claimable' || (x.state === 'claimed' && claims.task.justClaimed.has(x.code)));
        // easiest first: the fewest steps left, then the fixed order of the codes
        const open = d.tasks.filter((x) => x.state === 'open').sort((a, b) => (a.target - a.progress) - (b.target - b.progress));
        const done = d.tasks.filter((x) => x.state === 'claimed' && !claims.task.justClaimed.has(x.code));
        const row = (x: DailyTask, i: number) => <TaskRow key={x.code} x={x} i={i} claim={claims.task} friends={friendList} actions={actions} />;
        return (
          <>
            <GiftCard d={d} claim={claims.gift} />
            {ready.length > 0 && (
              <section data-name="tasks.ready" className="flex w-full flex-col gap-2">
                <h2 data-name="tasks.ready-title" className="mt-3 text-h4">{t('uiTasksReady')}</h2>
                <ul data-name="tasks.ready-list" className="m-0 flex w-full flex-col gap-2 p-0 text-start">{ready.map(row)}</ul>
              </section>
            )}
            {open.length > 0 && (
              <section data-name="tasks.open" className="flex w-full flex-col gap-2">
                <h2 data-name="tasks.today-title" className="mt-3 text-h4">{t('uiTasksToday')}</h2>
                <ul data-name="tasks.list" className="m-0 flex w-full flex-col gap-2 p-0 text-start">{open.map(row)}</ul>
              </section>
            )}
            {done.length > 0 && (
              <details data-name="tasks.done" className="flex w-full flex-col gap-2">
                <summary data-name="tasks.done-title" className="mt-3 cursor-pointer text-h4">{t('uiTasksDone')} ({done.length})</summary>
                <ul data-name="tasks.done-list" className="m-0 flex w-full flex-col gap-2 p-0 text-start">{done.map((x, i) => row(x, i))}</ul>
              </details>
            )}
            {showFriends && <FriendTrees friends={friendList} invite={() => setSharing(true)} />}
            {tree.data && <Sheet name="tasks.invite-sheet" open={sharing} onOpenChange={setSharing} title={t('uiTasksInvite')}><ShareSheet treeId={tree.data.id} ownerName={tree.data.ownerName} /></Sheet>}
          </>
        );
      }}</Q>
      <Referrals onInvite={tree.data ? () => setSharing(true) : undefined} />
    </Screen>
  );
}

export function Tasks() { return <Authed><Back to="/home" /><Body /></Authed>; }
