import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { ApiFailure } from '../api/errors.ts';
import { useDaily, useMyTree } from '../api/hooks.ts';
import { useBoot } from '../boot.tsx';
import { parseTreeParam } from '../flows/guess.ts';
import { useI18n } from '../i18n/index.tsx';
import { Tree } from '../tree/Tree.tsx';
import { BaubleAvatar } from '../ui/art.tsx';
import { Button, IconButton } from '../ui/Button.tsx';
import { asLevel, LEVEL_KEYS } from '../flows/levels.ts';
import { Card } from '../ui/Card.tsx';
import { Chip } from '../ui/Chip.tsx';
import { Icon, type IconName } from '../ui/icons.tsx';
import { LevelProgress } from '../ui/LevelProgress.tsx';
import { Nav } from '../ui/Nav.tsx';
import { Ring } from '../ui/Progress.tsx';
import { Screen } from '../ui/Screen.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { ShareSheet } from '../ui/ShareSheet.tsx';
import { BootError, EmptyState, ErrorState, Skeleton } from '../ui/States.tsx';
import { DeleteGuess, RemovedGuesses, type Removed } from './OwnerGuess.tsx';

let deepLinkHandled = false; // a friend's link opens the guess flow once per app start, not on every visit to Home
/** For tests: start a fresh app run. */
export const resetDeepLink = () => { deepLinkHandled = false; };

const STEPS: [IconName, 'uiHow1' | 'uiHow2' | 'uiHow3'][] = [['sparkles', 'uiHow1'], ['share', 'uiHow2'], ['star', 'uiHow3']];

export function Home() {
  const { t } = useI18n();
  const { boot, retry, launch } = useBoot();
  const navigate = useNavigate();
  const tree = useMyTree(boot.status === 'ready');
  const friendTree = parseTreeParam(launch.startParam);
  const daily = useDaily(boot.status === 'ready' && !tree.error);
  const [sharing, setSharing] = useState(false);
  const [open, setOpen] = useState<{ id?: number | undefined; displayName: string; score: number; slot: number } | null>(null);
  const [removed, setRemoved] = useState<Removed[]>([]);
  useEffect(() => {
    // `startapp=letters` is the "open the wishes" button of the wish-opening push (W2)
    const target = friendTree ? `/g/${friendTree}` : launch.startParam === 'letters' ? '/letters' : null;
    if (boot.status === 'ready' && target && !deepLinkHandled) { deepLinkHandled = true; navigate(target, { replace: true }); }
  }, [boot.status, friendTree, launch.startParam, navigate]);
  if (boot.status === 'pending' || (boot.status === 'ready' && tree.isPending)) return <Skeleton />;
  if (boot.status !== 'ready') return <BootError boot={boot} retry={retry} />;
  if (tree.error instanceof ApiFailure && tree.error.code === 'NOT_FOUND') {
    return (
      <>
        <Screen align="center" title={t('uiHomeNoTree')} art={<Tree ornaments={[]} placeholders />}>
          <Button variant="accent" trailing="arrowRight" onClick={() => navigate('/create')}>{t('uiHomeCreate')}</Button>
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
  if (tree.error) return <ErrorState error={tree.error} onRetry={() => void tree.refetch()} />;
  const data = tree.data!;
  const friends = [...data.ornaments].sort((a, b) => b.score - a.score);
  return (
    <>
      <Screen align="center" title={data.title || t('uiHomeTree')} art={<Tree ornaments={data.ornaments} />}>
        <div className="flex flex-wrap items-center justify-center gap-2"><Chip icon="star">{t('uiBaubles', { n: data.guessCount })}</Chip><Chip icon="trophy" tone="gold">{t('uiLevelNow', { level: t(LEVEL_KEYS[asLevel(data.level)]) })}</Chip></div>
        <LevelProgress count={data.guessCount} />
        <div className="flex w-full flex-col gap-3 text-start">
          <div className="flex items-center gap-2"><Button variant="accent" icon="share" onClick={() => setSharing(true)}>{t('uiShare')}</Button><IconButton icon="wrench" label={t('uiTreeSettings')} onClick={() => navigate('/tree/settings')} className="shrink-0" /></div>
          <button type="button" onClick={() => navigate('/tasks')} data-testid="home-tasks" className="press flex min-h-14 w-full items-center gap-3 rounded-(--radius-base) bg-surface-2 px-4 py-2 text-start font-semibold">
            <Icon name="star" className="shrink-0 text-accent-text" /><span className="min-w-0 flex-1">{t('uiHomeTasks')}</span>
            {daily.data?.gift.claimable && <Chip icon="bolt" tone="gold">{t('uiTaskGot', { n: daily.data.gift.points })}</Chip>}
            <Icon name="arrowRight" className="shrink-0 text-muted" />
          </button>
          <h2 className="mt-3 text-h4">{t('uiFriendsGuessed')}</h2>
          {friends.length === 0 ? <EmptyState text={t('uiNoGuesses')}><Button variant="ghost" icon="share" onClick={() => setSharing(true)}>{t('uiShare')}</Button></EmptyState> : (
            <ul className="m-0 flex flex-wrap gap-2 p-0">{friends.map((o) => (
              <li key={o.slot} className="list-none">
                <button type="button" onClick={() => setOpen(o)} className="press inline-flex min-h-12 max-w-full items-center gap-2 rounded-full bg-surface-2 px-4 text-sm font-semibold"><span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full bg-accent" /><span className="min-w-0 truncate">{o.displayName} · {o.score}</span></button>
              </li>
            ))}</ul>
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
              <p className="m-0 min-w-0 flex-1 font-heading text-h4 font-bold">{t('uiGuessResult', { score: open.score })}</p>
              <Ring percent={open.score * 10} />
            </div>
            {open.id !== undefined && <DeleteGuess key={open.id} id={open.id} name={open.displayName} onDeleted={(r) => { setRemoved((x) => [...x.filter((y) => y.id !== r.id), r]); setOpen(null); }} />}
          </>
        )}
      </Sheet>
    </>
  );
}
