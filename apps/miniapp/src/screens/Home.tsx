import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { ApiFailure } from '../api/errors.ts';
import { useBalance, useDaily, useGate, useMe, useMyTree, useStats } from '../api/hooks.ts';
import { useBoot } from '../boot.tsx';
import { parseTreeParam } from '../flows/guess.ts';
import { useI18n } from '../i18n/index.tsx';
import { Tree } from '../tree/Tree.tsx';
import { BaubleAvatar } from '../ui/art.tsx';
import { Button, IconButton } from '../ui/Button.tsx';
import { asLevel, LEVEL_KEYS } from '../flows/levels.ts';
import { Card } from '../ui/Card.tsx';
import { Chip } from '../ui/Chip.tsx';
import { GateSheet } from '../ui/GateSheet.tsx';
import { Icon, type IconName } from '../ui/icons.tsx';
import { LevelProgress } from '../ui/LevelProgress.tsx';
import { Nav } from '../ui/Nav.tsx';
import { Ring } from '../ui/Progress.tsx';
import { Screen } from '../ui/Screen.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { ShareSheet } from '../ui/ShareSheet.tsx';
import { BootError, ErrorState, Skeleton } from '../ui/States.tsx';
import { DeleteGuess, RemovedGuesses, type Removed } from './OwnerGuess.tsx';
import { FirstShare } from './home/FirstShare.tsx';
import { Tile } from './home/Tile.tsx';
import { TreeReady } from './home/TreeReady.tsx';

let deepLinkHandled = false; // a friend's link opens the guess flow once per app start, not on every visit to Home
let treeWasMissing = false; // Home showed "no tree yet" in this run: the next tree with no guesses is a fresh one, so celebrate it once
/** For tests: start a fresh app run. */
export const resetDeepLink = () => { deepLinkHandled = false; treeWasMissing = false; };

const STEPS: [IconName, 'uiHow1' | 'uiHow2' | 'uiHow3'][] = [['sparkles', 'uiHow1'], ['share', 'uiHow2'], ['star', 'uiHow3']];

/** The first screen of a person without a tree: the empty tree, the numbers (players above 1 000, days to New Year), how it works, and the one button. */
function NoTreeHome({ stats, onCreate }: { stats: { players: number | null; days: number | null } | undefined; onCreate: () => void }) {
  const { t } = useI18n();
  return (
    <>
      <Screen align="center" title={t('uiHomeNoTree')} art={<Tree ornaments={[]} placeholders />}>
        {(stats?.players != null || stats?.days != null) && (
          <div className="flex flex-wrap items-center justify-center gap-2">
            {stats.players != null && <Chip icon="user">{t('uiStatPlayers', { n: stats.players.toLocaleString('en-US').replace(/,/g, '\u00a0') })}</Chip>}
            {stats.days != null && <Chip icon="star">{t('uiStatDays', { n: stats.days })}</Chip>}
          </div>
        )}
        <Button variant="accent" trailing="arrowRight" onClick={onCreate}>{t('uiHomeCreate')}</Button>
        <h2 className="mt-4 self-start text-h4">{t('uiHowTitle')}</h2>
        <ol className="m-0 flex w-full list-none flex-col gap-2 p-0 text-start">
          {STEPS.map(([icon, k], i) => (
            <li key={k}><Card className="flex items-center gap-3 p-3"><span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-2 text-accent-text"><Icon name={icon} size={20} /></span><span className="min-w-0">{i + 1}. {t(k)}</span></Card></li>
          ))}
        </ol>
      </Screen>
      <Nav />
    </>
  );
}

export function Home() {
  const { t } = useI18n();
  const { boot, retry, launch } = useBoot();
  const navigate = useNavigate();
  const ready = boot.status === 'ready';
  // onboarding v2: the server's gate decides. Before the terms and age are in, the person sees the first screen (no tree, the numbers) and is asked only when they press "make my tree".
  const gate = useGate(ready);
  const gateOpen = gate.open === true;
  const me = useMe(ready && gate.open === false);
  const tree = useMyTree(ready && gateOpen);
  const friendTree = parseTreeParam(launch.startParam);
  const daily = useDaily(ready && gateOpen && !tree.error);
  const balance = useBalance(ready && gateOpen && !tree.error);
  const stats = useStats(ready && (gate.open === false || (tree.error instanceof ApiFailure && tree.error.code === 'NOT_FOUND')));
  const [askGate, setAskGate] = useState(false);
  const [celebrated, setCelebrated] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [open, setOpen] = useState<{ id?: number | undefined; displayName: string; score: number; slot: number } | null>(null);
  const [removed, setRemoved] = useState<Removed[]>([]);
  useEffect(() => {
    // `startapp=letters` is the "open the wishes" button of the wish-opening push (W2); `startapp=wallet` is the "My points" button of /start (ARCHA.57)
    const target = friendTree ? `/g/${friendTree}` : launch.startParam === 'letters' ? '/letters' : launch.startParam === 'wallet' ? '/wallet' : null;
    if (boot.status === 'ready' && target && !deepLinkHandled) { deepLinkHandled = true; navigate(target, { replace: true }); }
  }, [boot.status, friendTree, launch.startParam, navigate]);
  if (tree.error instanceof ApiFailure && tree.error.code === 'NOT_FOUND') treeWasMissing = true;
  if (boot.status === 'pending') return <Skeleton />;
  if (boot.status !== 'ready') return <BootError boot={boot} retry={retry} />;
  if (gate.isPending) return <Skeleton />;
  if (gate.error) return <ErrorState error={gate.error} onRetry={() => void gate.refetch()} />;
  if (gate.open === false) {
    if (me.isPending) return <Skeleton />;
    // someone who already has a tree must accept the (new) terms before it opens: the full screens, then back here
    if (me.data?.hasTree) return <Navigate to="/consent" state={{ next: '/home' }} replace />;
    treeWasMissing = true;
    return (
      <>
        <NoTreeHome stats={stats.data} onCreate={() => setAskGate(true)} />
        <GateSheet open={askGate} onOpenChange={setAskGate} onDone={() => navigate('/create')} />
      </>
    );
  }
  if (tree.isPending) return <Skeleton />;
  if (tree.error instanceof ApiFailure && tree.error.code === 'NOT_FOUND') return <NoTreeHome stats={stats.data} onCreate={() => navigate('/create')} />;
  if (tree.error) return <ErrorState error={tree.error} onRetry={() => void tree.refetch()} />;
  const data = tree.data!;
  const friends = [...data.ornaments].sort((a, b) => b.score - a.score);
  if (treeWasMissing && !celebrated && data.guessCount === 0) {
    return <TreeReady treeId={data.id} ownerName={data.ownerName} title={data.title} onDone={() => { treeWasMissing = false; setCelebrated(true); }} />;
  }
  return (
    <>
      <Screen align="center" title={data.title || t('uiHomeTree')} art={
        <div className="flex w-full flex-col gap-3">
          <header className="flex items-center gap-3 text-start">
            <BaubleAvatar name={data.ownerName} size={40} />
            <p className="m-0 min-w-0 flex-1 truncate font-heading text-h4 font-bold">{t('uiHomeHello', { name: data.ownerName })}</p>
            {balance.data && <Chip icon="bolt" tone="gold" className="shrink-0">{t('uiBalance', { n: balance.data.balance })}</Chip>}
          </header>
          <Tree ornaments={data.ornaments} placeholders={data.ornaments.length === 0} />
        </div>
      }>
        <div className="flex flex-wrap items-center justify-center gap-2"><Chip icon="star">{t('uiBaubles', { n: data.guessCount })}</Chip><Chip icon="user">{t('uiHomeFriendsN', { n: data.ornaments.length })}</Chip><Chip icon="trophy" tone="gold">{t('uiLevelNow', { level: t(LEVEL_KEYS[asLevel(data.level)]) })}</Chip></div>
        <LevelProgress count={data.guessCount} />
        <div className="flex w-full gap-2">
          <Tile icon="share" label={t('uiShareShort')} onClick={() => setSharing(true)} />
          <Tile icon="podium" label={t('uiNavBoard')} onClick={() => navigate('/board')} />
          <Tile icon="mail" label={t('uiNavLetters')} onClick={() => navigate('/letters')} />
        </div>
        <div className="flex w-full flex-col gap-3 text-start">
          <div className="flex items-center gap-2"><Button variant="accent" icon="share" onClick={() => setSharing(true)}>{t('uiShare')}</Button><IconButton icon="wrench" label={t('uiTreeSettings')} onClick={() => navigate('/tree/settings')} className="shrink-0" /></div>
          <button type="button" onClick={() => navigate('/tasks')} data-testid="home-tasks" className="press flex min-h-14 w-full items-center gap-3 rounded-(--radius-base) bg-surface-2 px-4 py-2 text-start font-semibold">
            <Icon name="star" className="shrink-0 text-accent-text" /><span className="min-w-0 flex-1">{t('uiHomeTasks')}</span>
            {daily.data?.gift.claimable && <Chip icon="bolt" tone="gold">{t('uiTaskGot', { n: daily.data.gift.points })}</Chip>}
            <Icon name="arrowRight" className="shrink-0 text-muted" />
          </button>
          {friends.length === 0 ? <FirstShare treeId={data.id} ownerName={data.ownerName} onMore={() => setSharing(true)} /> : (
            <>
              <h2 className="mt-3 text-h4">{t('uiFriendsGuessed')}</h2>
              <ul className="m-0 flex flex-wrap gap-2 p-0">{friends.map((o) => (
                <li key={o.slot} className="list-none">
                  <button type="button" onClick={() => setOpen(o)} className="press inline-flex min-h-12 max-w-full items-center gap-2 rounded-full bg-surface-2 px-4 text-sm font-semibold"><span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full bg-accent" /><span className="min-w-0 truncate">{o.displayName} · {o.score}</span></button>
                </li>
              ))}</ul>
            </>
          )}
          <RemovedGuesses items={removed} onRestored={(id) => setRemoved((x) => x.filter((r) => r.id !== id))} />
        </div>
      </Screen>
      <Nav />
      <Sheet open={sharing} onOpenChange={setSharing} title={t('uiShare')}><ShareSheet treeId={data.id} ownerName={data.ownerName} title={data.title} /></Sheet>
      <Sheet open={open !== null} onOpenChange={(o) => { if (!o) setOpen(null); }} title={open?.displayName ?? ''}>
        {open && (
          <>
            <div className="flex items-center gap-4 rounded-(--radius-base) bg-surface p-4">
              <BaubleAvatar name={open.displayName} slot={open.slot} size={56} />
              <div className="min-w-0 flex-1">
                <p className="m-0 font-heading text-h4 font-bold tabular-nums">{t('uiOrnFound', { n: open.score })}</p>
                <p className="m-0 text-sm text-muted">{t('uiOrnFoundHint')}</p>
              </div>
              <Ring percent={open.score * 10} />
            </div>
            {open.id !== undefined && <DeleteGuess key={open.id} id={open.id} name={open.displayName} onDeleted={(r) => { setRemoved((x) => [...x.filter((y) => y.id !== r.id), r]); setOpen(null); }} />}
          </>
        )}
      </Sheet>
    </>
  );
}
