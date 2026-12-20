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
import { haptic } from '../telegram/index.ts';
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
    onSuccess: async (r) => { haptic.notify('success'); toast(t(r.paid ? 'uiDailyGot' : 'uiDailyPending', { n: r.points, streak: r.streak }), 'success'); await done(); },
    onError: fail,
    onSettled: () => { lock.current = false; },
  });
  const task = useMutation({
    mutationFn: (code: TaskCode) => unwrap(api.POST('/v1/me/daily/tasks/claim', { body: { code } })),
    onSuccess: async (r) => { haptic.notify('success'); toast(t(r.paid ? 'uiTaskGot' : 'uiDailyPending', { n: r.points }), 'success'); await done(); },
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
    <section className="glass-panel gift-glow page-in flex flex-col gap-3 p-4" data-testid="daily-gift">
      <div className="flex items-center gap-3">
        <span aria-hidden className="gold-disc flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-accent-text"><Gift size={32} weight="duotone" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="m-0 text-h4">{t('uiDailyGift')}</h2>
          <p className="m-0 text-muted">{t('uiDailyStreak', { n: g.streak })}</p>
        </div>
        <Chip icon="bolt" tone="gold">{t('uiTaskGot', { n: g.points })}</Chip>
      </div>
      {next && !g.claimed && <p className="m-0 text-muted">{t('uiDailyNextBonus', { days: next.days, bonus: next.bonus })}</p>}
      {g.needsTree ? (
        <><p className="m-0 text-muted">{t('uiDailyNeedTree')}</p><Button variant="accent" trailing="arrowRight" onClick={() => navigate('/create')}>{t('uiDailyMake')}</Button></>
      ) : g.claimed ? (
        <Button variant="ghost" icon="checkCircle" className="glass-chip" disabled>{t('uiDailyGiftDone')}</Button>
      ) : (
        <Button variant="accent" icon="sparkles" disabled={!g.claimable || claim.pending} busy={claim.pending} onClick={claim.claim}>{t('uiDailyGiftClaim')}</Button>
      )}
    </section>
  );
}

/** One task of the day: a glass row with a gold bar, the reward in gold, and a glass claim button when it is ready. */
function TaskRow({ x, i, claim }: { x: Daily['tasks'][number]; i: number; claim: ReturnType<typeof useClaims>['task'] }) {
  const { t } = useI18n();
  const busy = claim.pending && claim.variables === x.code;
  const claimed = x.state === 'claimed';
  return (
    <li className="page-in list-none" style={{ animationDelay: `${Math.min(i, 6) * 60}ms` }} data-testid={`task-${x.code}`} data-state={x.state}>
      <div className="glass-panel flex flex-col gap-2 p-3">
        <div className="flex items-start gap-3">
          <span aria-hidden className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${claimed ? 'bg-success/15 text-success' : 'gold-disc text-accent-text'}`}>
            {claimed ? <CheckCircle size={22} weight="duotone" /> : <Clock size={22} weight="duotone" />}
          </span>
          <span className="min-w-0 flex-1 pt-1 font-semibold">{t(TASK_KEYS[x.code])}</span>
          <span className="shrink-0 pt-1 font-heading font-bold text-muted tabular-nums">{x.progress}/{x.target}</span>
        </div>
        <BarProgress value={x.progress} max={x.target} label={t(TASK_KEYS[x.code])} />
        {x.state === 'claimable' && <Button variant="ghost" icon="bolt" className="glass-chip !text-accent-text" disabled={claim.pending} busy={busy} onClick={() => claim.claim(x.code)}>{t('uiTaskClaim', { n: x.points })}</Button>}
        {claimed && <Chip icon="check" tone="success">{t('uiTaskClaimed')}</Chip>}
        {x.state === 'open' && <span className="glass-chip self-start rounded-full px-3 py-1 font-heading text-sm font-bold text-accent-text">{t('uiTaskGot', { n: x.points })}</span>}
      </div>
    </li>
  );
}

const LEVEL_ORDER = ['plain', 'silver', 'gold', 'diamond'] as const;

/** Referral numbers: counts only, never a name. The counts are big gold numbers on glass tiles. */
function Referrals() {
  const { t } = useI18n();
  const q = useQuery({ ...referralsQuery(api) });
  return (
    <section className="flex w-full flex-col gap-2 text-start" aria-labelledby="ref-title" data-testid="referrals">
      <h2 id="ref-title" className="mt-3 text-h4">{t('uiRefTitle')}</h2>
      <Q q={q} rows={2}>{(r) => (
        <>
          <ul className="m-0 grid grid-cols-3 gap-2 p-0">
            {([['uiRefOpened', r.opened], ['uiRefJoined', r.joined], ['uiRefGuessed', r.guessed]] as const).map(([k, n]) => (
              <li key={k} className="list-none"><div className="glass-panel flex h-full flex-col items-center gap-1 p-2 text-center"><span className="font-heading text-h3 font-black leading-none text-accent-text tabular-nums">{n}</span><span className="text-sm text-muted">{t(k)}</span></div></li>
            ))}
          </ul>
          <div className="glass-panel flex flex-col gap-2 p-3">
            <p className="m-0 font-semibold">{t('uiRefLevels')}</p>
            <div className="flex flex-wrap gap-2">{LEVEL_ORDER.map((l) => <span key={l} className="glass-chip inline-flex min-h-8 items-center rounded-full px-3 text-sm font-semibold">{t(LEVEL_KEYS[l])}: {r.treeLevels[l]}</span>)}</div>
          </div>
          <div className="glass-panel p-3">{r.rewards ? <p className="m-0">{t('uiRefRewards')}: <b className="font-heading font-black text-accent-text tabular-nums">{r.rewards.points}</b></p> : <p className="m-0 text-muted">{t('uiRefNoRewards')}</p>}</div>
          <p className="m-0 text-sm text-muted">{t('uiRefNote')}</p>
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
    <Screen title={t('uiTasksTitle')} hint={t('uiTasksNote')}>
      <Q q={q} rows={4}>{(d) => (
        <>
          <GiftCard d={d} claim={claims.gift} />
          <h2 className="mt-3 text-h4">{t('uiTasksToday')}</h2>
          <ul className="m-0 flex w-full flex-col gap-2 p-0 text-start">{d.tasks.map((x, i) => <TaskRow key={x.code} x={x} i={i} claim={claims.task} />)}</ul>
          {tree.data && <Button variant="ghost" icon="share" className="glass-chip" onClick={() => setSharing(true)}>{t('uiTasksInvite')}</Button>}
          {tree.data && <Sheet open={sharing} onOpenChange={setSharing} title={t('uiTasksInvite')}><ShareSheet treeId={tree.data.id} ownerName={tree.data.ownerName} /></Sheet>}
        </>
      )}</Q>
      <Referrals />
    </Screen>
  );
}

export function Tasks() { return <Authed><Back to="/home" /><Body /></Authed>; }
