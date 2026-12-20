import '../styles/lazy.css';
import { CheckCircle, Clock, Gift } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { unwrap } from '../api/client.ts';
import { errorView } from '../api/errors.ts';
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
type TaskCode = Daily['tasks'][number]['code'];
const TASK_KEYS: Record<TaskCode, Key> = {
  guess_1: 'uiTaskGuess1', guess_3: 'uiTaskGuess3', friend_guessed: 'uiTaskFriendGuessed',
  friends_guessed_3: 'uiTaskFriendsGuessed3', wish_1: 'uiTaskWish1', high_score: 'uiTaskHighScore',
};
/** "Qanday bajaraman?": how to do each task. The friend-tree tasks open the leaderboard, where the friends' trees are. */
const TASK_HINT: Record<TaskCode, Key> = {
  guess_1: 'uiTaskHintFriendTree', guess_3: 'uiTaskHintFriendTree', high_score: 'uiTaskHintFriendTree', wish_1: 'uiTaskHintWish',
  friend_guessed: 'uiTaskHintInvite', friends_guessed_3: 'uiTaskHintInvite',
};
const BOARD_TASKS: ReadonlySet<TaskCode> = new Set(['guess_1', 'guess_3', 'high_score', 'wish_1']);

/** The gift and the three tasks. Every claim is a server call: the server re-reads the events and the day, the screen only shows the answer. */
function useClaims() {
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const done = async () => { await Promise.all([qc.invalidateQueries({ queryKey: ['daily'] }), qc.invalidateQueries({ queryKey: ['me', 'balance'] })]); };
  const fail = (e: unknown) => { haptic.notify('error'); toast(t(errorView(e).body), 'error'); void qc.invalidateQueries({ queryKey: ['daily'] }); };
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
    onSuccess: async (r) => { haptic.notify('success'); sfx.task(); toast(t(r.paid ? 'uiTaskGot' : 'uiDailyPending', { n: r.points }), 'success'); await done(); },
    onError: fail,
    onSettled: () => { lock.current = false; },
  });
  const once = (go: () => void) => { if (lock.current) return; lock.current = true; go(); };
  return { gift: { pending: gift.isPending, claim: () => once(() => gift.mutate()) }, task: { pending: task.isPending, variables: task.variables, claim: (c: TaskCode) => once(() => task.mutate(c)) } };
}

/** The daily gift and its streak: the glass card at the top of the screen, lit gold (owner decision 36). The one gold button is the claim. */
function GiftCard({ d, claim }: { d: Daily; claim: ReturnType<typeof useClaims>['gift'] }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const g = d.gift;
  const next = g.milestones.find((m) => m.days > g.streak);
  return (
    <section data-name="tasks.gift-card" className="glass-panel gift-glow page-in flex flex-col gap-3 p-4" data-testid="daily-gift">
      <div className="flex items-center gap-3">
        <span aria-hidden data-name="tasks.gift-icon" className="gold-disc flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-accent-text"><Gift size={32} weight="duotone" /></span>
        <div className="min-w-0 flex-1">
          <h2 data-name="tasks.gift-title" className="m-0 text-h4">{t('uiDailyGift')}</h2>
          <p data-name="tasks.gift-streak" className="m-0 text-muted">{t('uiDailyStreak', { n: g.streak })}</p>
        </div>
        <Chip name="tasks.gift-chip" icon="bolt" tone="gold">{t('uiTaskGot', { n: g.points })}</Chip>
      </div>
      {next && !g.claimed && <p data-name="tasks.gift-next" className="m-0 text-muted">{t('uiDailyNextBonus', { days: next.days, bonus: next.bonus })}</p>}
      {g.needsTree ? (
        <><p data-name="tasks.gift-need-tree" className="m-0 text-muted">{t('uiDailyNeedTree')}</p><Button name="tasks.gift-make-button" variant="accent" trailing="arrowRight" onClick={() => navigate('/create')}>{t('uiDailyMake')}</Button></>
      ) : g.claimed ? (
        <Button name="tasks.gift-done-button" variant="ghost" icon="checkCircle" className="glass-chip" disabled>{t('uiDailyGiftDone')}</Button>
      ) : (
        <Button name="tasks.gift-claim-button" variant="accent" icon="sparkles" disabled={!g.claimable || claim.pending} busy={claim.pending} onClick={claim.claim}>{t('uiDailyGiftClaim')}</Button>
      )}
    </section>
  );
}

/** One task of the day: a glass row with a gold bar, the reward in gold, and a glass claim button when it is ready. */
function TaskRow({ x, i, claim }: { x: Daily['tasks'][number]; i: number; claim: ReturnType<typeof useClaims>['task'] }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const busy = claim.pending && claim.variables === x.code;
  const claimed = x.state === 'claimed';
  return (
    <li className="page-in list-none" style={{ animationDelay: `${Math.min(i, 6) * 60}ms` }} data-testid={`task-${x.code}`} data-state={x.state}>
      <div data-name="tasks.task" className="glass-panel flex flex-col gap-2 p-3">
        <div className="flex items-start gap-3">
          <span aria-hidden className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${claimed ? 'bg-success/15 text-success' : 'gold-disc text-accent-text'}`}>
            {claimed ? <CheckCircle data-name="tasks.task-done-icon" size={22} weight="duotone" /> : <Clock data-name="tasks.task-open-icon" size={22} weight="duotone" />}
          </span>
          <span data-name="tasks.task-title" className="min-w-0 flex-1 pt-1 font-semibold">{t(TASK_KEYS[x.code])}</span>
          <span data-name="tasks.task-progress" className="shrink-0 pt-1 font-heading font-bold text-muted tabular-nums">{x.progress}/{x.target}</span>
        </div>
        <BarProgress name="tasks.task-bar" value={x.progress} max={x.target} label={t(TASK_KEYS[x.code])} />
        {x.state === 'claimable' && <Button name="tasks.task-claim-button" variant="ghost" icon="bolt" className="glass-chip !text-accent-text" disabled={claim.pending} busy={busy} onClick={() => claim.claim(x.code)}>{t('uiTaskClaim', { n: x.points })}</Button>}
        {!claimed && (
          <div data-name="tasks.task-how" className="flex flex-col gap-1 border-t border-line pt-2">
            <p className="m-0 text-sm font-semibold">{t('uiTaskHowTitle')}</p>
            <p data-name="tasks.task-hint" className="m-0 text-sm text-muted">{t(TASK_HINT[x.code])}</p>
            {BOARD_TASKS.has(x.code) && <Button name="tasks.task-board-button" variant="ghost" icon="globe" className="glass-chip self-start" onClick={() => navigate('/board')}>{t('uiTaskOpenBoard')}</Button>}
          </div>
        )}
        {claimed && <Chip name="tasks.task-claimed-chip" icon="check" tone="success">{t('uiTaskClaimed')}</Chip>}
        {x.state === 'open' && <span data-name="tasks.task-reward" className="glass-chip self-start rounded-full px-3 py-1 font-heading text-sm font-bold text-accent-text">{t('uiTaskGot', { n: x.points })}</span>}
      </div>
    </li>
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
  const tree = useMyTree(true);
  const claims = useClaims();
  const [sharing, setSharing] = useState(false);
  return (
    <Screen name="tasks" title={t('uiTasksTitle')} hint={t('uiTasksNote')}>
      <Q q={q} rows={4}>{(d) => (
        <>
          <GiftCard d={d} claim={claims.gift} />
          <h2 data-name="tasks.today-title" className="mt-3 text-h4">{t('uiTasksToday')}</h2>
          <ul data-name="tasks.list" className="m-0 flex w-full flex-col gap-2 p-0 text-start">{d.tasks.map((x, i) => <TaskRow key={x.code} x={x} i={i} claim={claims.task} />)}</ul>
          {tree.data && <Sheet name="tasks.invite-sheet" open={sharing} onOpenChange={setSharing} title={t('uiTasksInvite')}><ShareSheet treeId={tree.data.id} ownerName={tree.data.ownerName} /></Sheet>}
        </>
      )}</Q>
      <Referrals onInvite={tree.data ? () => setSharing(true) : undefined} />
    </Screen>
  );
}

export function Tasks() { return <Authed><Back to="/home" /><Body /></Authed>; }
