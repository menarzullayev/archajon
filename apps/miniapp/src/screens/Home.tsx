import { lazy, Suspense, useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { ApiFailure } from '../api/errors.ts';
import { useBalance, useDaily, useExperiments, useGate, useMe, useMyTree, useStats } from '../api/hooks.ts';
import { useBoot } from '../boot.tsx';
import { parseTreeParam } from '../flows/guess.ts';
import { parseGuestParam } from '../flows/guest.ts';
import { parseCompatParam } from '../flows/compat.ts';
import { parseGroupParam } from '../flows/secrets.ts';
import { useI18n } from '../i18n/index.tsx';
import { BaubleAvatar } from '../ui/art.tsx';
import { Button, IconButton } from '../ui/Button.tsx';
import { asLevel, LEVEL_KEYS } from '../flows/levels.ts';
import { Chip } from '../ui/Chip.tsx';
import { GateSheet } from '../ui/GateSheetLazy.tsx';
import { Icon } from '../ui/icons.tsx';
import { Named } from '../ui/Named.tsx';
import { LevelProgress } from '../ui/LevelProgress.tsx';
import { Ring } from '../ui/Progress.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { ShareSheet } from '../ui/ShareSheetLazy.tsx';
import { BootError, ErrorState, Skeleton } from '../ui/States.tsx';
import { DeleteGuess, RemovedGuesses, type Removed } from './OwnerGuess.tsx';
import { FirstShare } from './home/FirstShare.tsx';
import { Tile } from './home/Tile.tsx';
import { HomeHud } from '../ui/HudLazy.tsx';
import { telegramPhotoUrl } from '../telegram/index.ts';
import { NightHome, NightScene, PlacesCount } from './home/NightHome.tsx';
import { noteSeenTier } from '../tree/celebration.ts';
import type { CelebrateTier } from '../tree/tiers.ts';
import { sfx } from '../audio/sfx.ts';
import { questionsFor } from '@archajon/shared/quiz';

const TierMoment = lazy(() => import('./home/TierMoment.tsx').then((m) => ({ default: m.TierMoment })));
const TreeReady = lazy(() => import('./home/TreeReady.tsx').then((m) => ({ default: m.TreeReady })));

let deepLinkHandled = false; // a friend's link opens the guess flow once per app start, not on every visit to Home
let treeWasMissing = false; // Home showed "no tree yet" in this run: the next tree with no guesses is a fresh one, so celebrate it once
/** For tests: start a fresh app run. */
export const resetDeepLink = () => { deepLinkHandled = false; treeWasMissing = false; };

export function Home() {
  const { t } = useI18n();
  const { boot, retry, launch } = useBoot();
  const navigate = useNavigate();
  const ready = boot.status === 'ready';
  // onboarding v2: the server's gate decides. Before the terms and age are in, the person sees the first screen (no tree, the numbers) and is asked only when they press "make my tree".
  const gate = useGate(ready);
  const gateOpen = gate.open === true;
  const tree = useMyTree(ready && gateOpen);
  // B4 item 3, experiment home_share_label: the main share button shows the short or the long label
  const exp = useExperiments(ready && gateOpen);
  // the inviter of the first screen comes with /v1/me: needed before the terms and when there is no tree yet
  const firstScreen = ready && (gate.open === false || (gateOpen && tree.error instanceof ApiFailure && tree.error.code === 'NOT_FOUND'));
  const me = useMe(firstScreen);
  const friendTree = parseTreeParam(launch.startParam);
  // Moslik testi (B2): an invite link opens the test itself; nothing is drawn here first
  const compatTest = parseCompatParam(launch.startParam);
  // Kim bu? (B2): `g_<chatId>` from the bot's group button opens that group's secrets
  const groupChat = parseGroupParam(launch.startParam);
  // idea 31: a browser guest's result (p_<token>) is saved here, after the gate above (terms, privacy, age) has opened
  const guestToken = parseGuestParam(launch.startParam);
  const compatPath = compatTest ? `/compat/${compatTest}` : launch.startParam === 'moslik' ? '/compat' : groupChat ? `/groups/${groupChat}/secrets` : guestToken ? `/guest-claim/${guestToken}` : null;
  useEffect(() => { if (compatPath) navigate(compatPath, { replace: true }); }, [compatPath, navigate]);
  const daily = useDaily(ready && gateOpen && !tree.error);
  const balance = useBalance(ready && gateOpen && !tree.error);
  const stats = useStats(ready && (gate.open === false || (tree.error instanceof ApiFailure && tree.error.code === 'NOT_FOUND')));
  const [askGate, setAskGate] = useState(false);
  const [celebrated, setCelebrated] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [open, setOpen] = useState<{ id?: number | undefined; displayName: string; score: number; slot: number } | null>(null);
  const [removed, setRemoved] = useState<Removed[]>([]);
  const [moment, setMoment] = useState<{ tier: CelebrateTier } | null>(null);
  const treeId = tree.data?.id;
  const friendCount = tree.data?.ornaments.length;
  useEffect(() => {
    // owner decision 33: the tier moment plays once when the tree has crossed a decoration tier since the owner last saw it
    if (!treeId || friendCount === undefined) return;
    const tier = noteSeenTier(treeId, friendCount);
    if (tier) { setMoment({ tier }); sfx.chime(); }
  }, [treeId, friendCount]);
  useEffect(() => {
    // `startapp=letters` is the "open the wishes" button of the wish-opening push (W2); `startapp=wallet` is the "My points" button of /start (ARCHA.57)
    // `startapp=santa_<code>` (the group's Qorbobo button) joins that room; `startapp=santa_<room id>` opens a room the person is in
    const santa = /^santa_([A-Za-z0-9]{10})$/.exec(launch.startParam ?? '') ? `/qorbobo?join=${launch.startParam!.slice(6)}` : /^santa_([0-9a-f-]{36})$/i.test(launch.startParam ?? '') ? `/qorbobo/${launch.startParam!.slice(6)}` : null;
    const target = friendTree ? `/g/${friendTree}` : santa ?? (launch.startParam === 'letters' ? '/letters' : launch.startParam === 'wallet' ? '/wallet' : launch.startParam === 'friends' ? '/friends' : launch.startParam === 'find' ? '/find' : launch.startParam === 'spin' ? '/spin' : launch.startParam === 'portrait' ? '/portrait' : null);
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
        <NightHome players={stats.data?.players} days={stats.data?.days} zone={me.data?.timezone} onCreate={() => setAskGate(true)} invitedBy={me.data?.invitedBy ?? null} onOpenInviter={(id) => navigate(`/g/${id}`)} onLongPress={() => navigate('/workshop')} />
        <GateSheet open={askGate} onOpenChange={setAskGate} onDone={() => navigate('/create')} />
      </>
    );
  }
  if (tree.isPending) return <Skeleton />;
  if (tree.error instanceof ApiFailure && tree.error.code === 'NOT_FOUND') return <NightHome ready players={stats.data?.players} days={stats.data?.days} onCreate={() => navigate('/create')} invitedBy={me.data?.invitedBy ?? null} draftAnswered={me.data?.draftAnswered ?? null} onOpenInviter={(id) => navigate(`/g/${id}`)} onLongPress={() => navigate('/workshop')} />;
  if (tree.error) return <ErrorState error={tree.error} onRetry={() => void tree.refetch()} />;
  const data = tree.data!;
  const friends = [...data.ornaments].sort((a, b) => b.score - a.score);
  if (treeWasMissing && !celebrated && data.guessCount === 0) {
    return <Suspense fallback={null}><TreeReady treeId={data.id} ownerName={data.ownerName} title={data.title} onDone={() => { treeWasMissing = false; setCelebrated(true); }} /></Suspense>;
  }
  return (
    <>
      <NightScene name="home.screen" tree={{ ornaments: data.ornaments, growth: data.guessCount, placeholders: data.ornaments.length === 0, owner: data.ownerName, celebrate: moment?.tier ?? null, onPlace: () => setSharing(true) }} onLongPress={() => navigate('/workshop')} band={<><HomeHud ready name={data.ownerName} photo={telegramPhotoUrl(launch.initData)} onCreate={() => navigate('/create')} /><PlacesCount name="home.places-count" n={data.ornaments.length} at="bottom-2" /></>} top={<>
        <header data-name="home.header" className="relative z-10 flex items-center gap-3 px-edge pt-2 text-start">
          <BaubleAvatar regName="home.avatar" name={data.ownerName} size={40} />
          <p data-name="home.hello" dir="auto" className="m-0 line-clamp-2 min-w-0 flex-1 font-heading text-h4 font-bold text-snow"><Named text={t('uiHomeHello', { name: data.ownerName })} names={[data.ownerName]} /></p>
          <IconButton name="home.trees-button" icon="tree" label={t('uiMyTrees')} onClick={() => navigate('/trees')} className="shrink-0" />
          <IconButton name="home.workshop-button" icon="palette" label={t('uiWorkshopTitle')} onClick={() => navigate('/workshop')} className="shrink-0" />
        </header>
        <h1 data-name="home.title" className="pointer-events-none relative z-10 m-0 mt-3 line-clamp-2 px-edge text-center font-heading text-h1 leading-tight font-black text-snow">{data.title || t('uiHomeTree')}</h1>
      </>}>
      <section data-name="home.panel" className="page-in glass-panel relative z-10 mx-edge mb-2 flex flex-col items-center gap-3 p-4 text-center">
        <div className="flex flex-wrap items-center justify-center gap-2"><Chip name="home.baubles-chip" icon="star">{t('uiBaubles', { n: data.guessCount })}</Chip><Chip name="home.friends-chip" icon="user">{t('uiHomeFriendsN', { n: data.ornaments.length })}</Chip><Chip name="home.level-chip" icon="trophy" tone="gold">{t('uiLevelNow', { level: t(LEVEL_KEYS[asLevel(data.level)]) })}</Chip></div>
        <LevelProgress name="home.level-progress" count={data.guessCount} />
        <div className="flex w-full gap-2">
          <Tile name="home.share-tile" icon="share" label={t('uiShareShort')} onClick={() => setSharing(true)} />
          <Tile name="home.board-tile" icon="podium" label={t('uiNavBoard')} onClick={() => navigate('/board')} />
          <Tile name="home.letters-tile" icon="mail" label={t('uiNavLetters')} onClick={() => navigate('/letters')} />
        </div>
        <div className="flex w-full flex-col gap-3 text-start">
          <div className="flex items-center gap-2"><Button name="home.share-button" variant="accent" icon="share" onClick={() => setSharing(true)}>{exp.data?.experiments.home_share_label === 'short' ? t('uiShareShort') : t('uiShare')}</Button><IconButton name="home.tree-settings-button" icon="wrench" label={t('uiTreeSettings')} onClick={() => navigate('/tree/settings')} className="shrink-0" /></div>
          <button type="button" onClick={() => navigate('/tasks')} data-testid="home-tasks" data-name="home.tasks-button" className="press flex min-h-14 w-full items-center gap-3 rounded-(--radius-base) bg-surface-2 px-4 py-2 text-start font-semibold">
            <Icon name="star" className="shrink-0 text-accent-text" /><span className="min-w-0 flex-1">{t('uiHomeTasks')}</span>
            {daily.data?.gift.claimable && <Chip name="home.task-gift-chip" icon="bolt" tone="gold">{t('uiTaskGot', { n: daily.data.gift.points })}</Chip>}
            <Icon name="arrowRight" className="shrink-0 text-muted" />
          </button>
          {friends.length === 0 ? <FirstShare treeId={data.id} ownerName={data.ownerName} onMore={() => setSharing(true)} /> : (
            <>
              <h2 data-name="home.friends-title" className="mt-3 text-h4">{t('uiFriendsGuessed')}</h2>
              <ul data-name="home.friends-list" className="m-0 flex flex-wrap gap-2 p-0">{friends.map((o) => (
                <li key={o.slot} className="list-none">
                  <button type="button" data-name="home.friend-button" onClick={() => setOpen(o)} className="press inline-flex min-h-12 max-w-full items-center gap-2 rounded-full bg-surface-2 px-4 text-sm font-semibold"><span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full bg-accent" /><span className="min-w-0 truncate">{o.displayName} · {o.score}</span></button>
                </li>
              ))}</ul>
            </>
          )}
          <RemovedGuesses items={removed} onRestored={(id) => setRemoved((x) => x.filter((r) => r.id !== id))} />
        </div>
      </section>
      </NightScene>
      {moment && <Suspense fallback={null}><TierMoment tier={moment.tier} treeId={data.id} ownerName={data.ownerName} title={data.title} onClose={() => setMoment(null)} /></Suspense>}
      <Sheet name="home.share-sheet" open={sharing} onOpenChange={setSharing} title={t('uiShare')}><ShareSheet treeId={data.id} ownerName={data.ownerName} title={data.title} /></Sheet>
      <Sheet name="home.friend-sheet" open={open !== null} onOpenChange={(o) => { if (!o) setOpen(null); }} title={open?.displayName ?? ''}>
        {open && (
          <>
            <div data-name="home.friend-card" className="flex items-center gap-4 rounded-(--radius-base) bg-surface p-4">
              <BaubleAvatar regName="home.friend-avatar" name={open.displayName} slot={open.slot} size={56} />
              <div className="min-w-0 flex-1">
                <p data-name="home.friend-score" className="m-0 font-heading text-h4 font-bold tabular-nums">{t('uiOrnFound', { n: open.score, total: questionsFor(data.topic) })}</p>
                <p data-name="home.friend-hint" className="m-0 text-sm text-muted">{t('uiOrnFoundHint', { total: questionsFor(data.topic) })}</p>
              </div>
              <Ring name="home.friend-ring" percent={Math.round((open.score * 100) / questionsFor(data.topic))} />
            </div>
            {open.id !== undefined && <DeleteGuess key={open.id} id={open.id} name={open.displayName} onDeleted={(r) => { setRemoved((x) => [...x.filter((y) => y.id !== r.id), r]); setOpen(null); }} />}
          </>
        )}
      </Sheet>
    </>
  );
}
