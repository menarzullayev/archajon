import '../styles/lazy.css';
import { Radio } from '../ui/Radio.tsx';
import { Crown } from '@phosphor-icons/react';
import { lazy, Suspense, useState, type CSSProperties } from 'react';
import { useBoard, type Category, type Period } from '../api/hooks.ts';
import { useNavigate } from 'react-router';
import { useMe } from '../api/hooks.ts';
import { useBoot } from '../boot.tsx';
import { useI18n } from '../i18n/index.tsx';
import type { Key } from '../i18n/translate.ts';
import { regionKey, type Region } from '../regions.ts';
import { BaubleAvatar } from '../ui/art.tsx';
import { useOwnAvatar } from '../ui/ownAvatar.ts';
import { Button } from '../ui/Button.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { Screen } from '../ui/Screen.tsx';
import { BootError, EmptyState, ErrorState, Skeleton } from '../ui/States.tsx';

// the night globe (owner decision 38) is its own lazy chunk: three.js only loads when the Map tab opens
const BoardGlobe = lazy(() => import('./BoardGlobe.tsx').then((m) => ({ default: m.BoardGlobe })));

/** The tabs: the four rankings and the night globe (owner decision 38), which is not a ranking of its own. */
type Tab = Category | 'map';
const PERIODS: [Period, Key][] = [['today', 'uiPeriodToday'], ['week', 'uiPeriodWeek'], ['all', 'uiPeriodAll']];
const CATEGORIES: [Tab, Key][] = [['points', 'uiCatPoints'], ['gifts', 'uiCatGifts'], ['friends', 'uiScopeFriends'], ['region', 'uiScopeRegion'], ['map', 'uiCatMap']];
// the period is one glass segmented control (Letters' pattern); the category is glass chips (owner decision 36)
const TAB = 'press min-h-11 min-w-0 flex-1 truncate rounded-full px-2 font-heading text-sm font-bold text-muted data-[state=checked]:bg-accent data-[state=checked]:text-accent-ink';
const CHIP = 'glass-chip press inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-full px-3 font-heading text-sm font-bold text-muted';
/** The podium's top edges: gold is the accent token; silver and bronze have no token. */
const MEDAL = ['var(--c-accent)', '#cfd8dc', '#cd7f32'] as const;
/** Rows come in one after another (capped, so a long board does not wait). */
const rowIn = (i: number): CSSProperties => ({ animationDelay: `${Math.min(i, 6) * 60}ms` });

type Data = NonNullable<ReturnType<typeof useBoard>['data']>;
type Entry = Data['entries'][number];

/** Top three on a podium (2-1-3, as in Stitch 32), the rest as glass rows. Fewer than three: rows only. */
function Rows({ entries, category }: { entries: Entry[]; category: Category }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const score = (e: Entry) => (category === 'gifts' ? t('uiGiftsN', { n: e.guessCount }) : t('uiBaubles', { n: e.guessCount }));
  const open = (e: Entry) => { if (!e.isMe) navigate(`/g/${e.treeId}`); };
  const who = (e: Entry) => (e.isMe ? t('uiYou') : e.ownerName);
  const row = (e: Entry, i: number) => (
    <li key={e.treeId} className="page-in list-none" style={rowIn(i)}>
      <button type="button" data-name="board.row-button" disabled={e.isMe} onClick={() => open(e)}
        className={`press glass-panel flex min-h-row w-full items-center gap-3 p-3 text-start ${e.isMe ? 'rank-me' : ''}`}>
        <span data-name="board.row-rank" className="w-7 shrink-0 text-center font-heading text-lg font-black text-muted">{e.rank}</span>
        <BaubleAvatar regName="board.row-avatar" name={e.ownerName} slot={e.rank} size={40} />
        <span data-name="board.row-title" className="min-w-0 flex-1 truncate">{e.title} <span className="text-muted">· {who(e)}</span></span>
        <span data-name="board.row-score" className="shrink-0 font-heading text-sm font-black text-accent-text">{score(e)}</span>
      </button>
    </li>
  );
  if (entries.length < 3) return <ol data-name="board.rows" className="m-0 flex flex-col gap-2 p-0">{entries.map(row)}</ol>;
  const [first, second, third] = entries as [Entry, Entry, Entry];
  // pos: 0 = first, 1 = second, 2 = third (the medal colour of the pedestal's top edge)
  const slot = (e: Entry, h: string, size: number, pos: number) => (
    <li key={e.treeId} data-name="board.podium-item" className="page-in flex min-w-0 flex-1 list-none flex-col items-center justify-end gap-2" style={rowIn(pos)}>
      {pos === 0 && <Crown data-name="board.podium-crown-icon" size={22} weight="duotone" aria-hidden className="text-accent-text" />}
      <BaubleAvatar regName="board.podium-avatar" name={e.ownerName} slot={e.rank} size={size} />
      <div data-name="board.podium-box" className={`glass-panel flex w-full flex-col items-center justify-center gap-1 px-1 py-3 text-center ${h} ${e.isMe ? 'rank-me' : ''}`}
        style={e.isMe ? undefined : { borderTopColor: MEDAL[pos], borderTopWidth: 3 }}>
        <span data-name="board.podium-rank" className="font-heading text-2xl leading-none font-black">{e.rank}</span>
        <span data-name="board.podium-name" className="w-full truncate text-sm font-semibold">{who(e)}</span>
        <span data-name="board.podium-score" className="font-heading text-sm font-black text-accent-text">{score(e)}</span>
      </div>
    </li>
  );
  return (
    <>
      <ol data-name="board.podium" className="m-0 mt-3 flex items-end gap-2 p-0">{slot(second, 'min-h-24', 52, 1)}{slot(first, 'min-h-32', 64, 0)}{slot(third, 'min-h-20', 52, 2)}</ol>
      <ol data-name="board.rest" start={4} className="m-0 flex flex-col gap-2 p-0">{entries.slice(3).map((e, i) => row(e, i + 3))}</ol>
    </>
  );
}

/** "Your rank", pinned above the tab bar: the caller's own place even when it is outside the listed top. */
function MyRank({ me, category }: { me: NonNullable<Data['me']>; category: Category }) {
  const { t } = useI18n();
  const own = useOwnAvatar();
  const text = me.treeId === null ? t('uiRankNoTree') : !me.listed ? t('uiRankUnlisted') : me.rank === null ? t('uiRankNone')
    : `${t('uiRankOf', { rank: me.rank })} · ${category === 'gifts' ? t('uiGiftsN', { n: me.score }) : t('uiBaubles', { n: me.score })}`;
  return (
    <section data-name="board.my-rank" aria-label={t('uiYourRank')} className="glass-panel glass-panel-strong rank-me sticky bottom-16 z-10 flex items-center gap-3 p-3">
      <BaubleAvatar regName="board.my-rank-avatar" name={own.name || t('uiYou')} slot={me.rank ?? 0} size={44} photo={own.photo} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h2 data-name="board.my-rank-title" className="m-0 text-sm font-semibold text-muted">{t('uiYourRank')}</h2>
        <p data-testid="my-rank" data-name="board.my-rank-text" className="m-0 font-heading text-base font-black">{text}</p>
      </div>
    </section>
  );
}

export function Board() {
  const { t, lang } = useI18n();
  const { boot, retry } = useBoot();
  const [tab, setTab] = useState<Tab>('points');
  const [period, setPeriod] = useState<Period>('today');
  const [how, setHow] = useState(false);
  // a dot on the night globe opens that region's ranking (owner decision 38); any other chip goes back to the viewer's own board
  const [place, setPlace] = useState<Region | null>(null);
  const onMap = tab === 'map';
  const category: Category = tab === 'map' ? 'points' : tab;
  const regionPick = tab === 'region' && place !== null ? place : undefined;
  // the region tab without a chosen region asks for no ranking: the pick is shown instead (owner decision 96)
  const me = useMe(boot.status === 'ready' && tab === 'region');
  const regionGate = tab === 'region' && place === null;
  const noRegion = regionGate && !!me.data && !me.data.region;
  const board = useBoard(category, period, boot.status === 'ready' && !onMap && !(regionGate && !me.data?.region), regionPick);
  const navigate = useNavigate();
  if (boot.status === 'error' || boot.status === 'no-telegram') return <BootError boot={boot} retry={retry} />;
  const updated = board.data ? (board.data.computedAt ? t('uiBoardUpdated', { time: new Date(board.data.computedAt).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' }) }) : t('uiBoardLive')) : '';
  // the viewer's own rank is shown on their own board only (a region opened from the globe may be another region)
  const ownBoard = place === null || place === me.data?.region;
  const pickedKey = regionPick ? regionKey(regionPick) : null;
  return (
    <>
      <Screen name="board" title={t('uiLeaderboard')}>
        <Radio.Root value={period} onValueChange={(v) => setPeriod(v as Period)} aria-label={t('uiPeriodLabel')} data-name="board.periods" className="glass-chip flex gap-1 rounded-full p-1">
            {PERIODS.map(([v, k]) => <Radio.Item key={v} value={v} data-name={`board.period-${v}`} className={TAB}>{t(k)}</Radio.Item>)}
          </Radio.Root>
        <Radio.Root value={tab} onValueChange={(v) => { setTab(v as Tab); setPlace(null); }} aria-label={t('uiCategoryLabel')} data-testid="board-tabs" data-name="board.tabs" className="-mx-4 flex flex-nowrap gap-1 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
          {CATEGORIES.map(([v, k]) => <Radio.Item key={v} value={v} data-name={`board.tab-${v}`} className={CHIP}>{t(k)}</Radio.Item>)}
        </Radio.Root>
        {onMap ? (
          <Suspense fallback={<Skeleton rows={3} />}>
            <BoardGlobe onPick={(r) => { setPlace(r); setTab('region'); }} emptyAction={<Button name="globe.create-button" variant="accent" onClick={() => navigate('/create')}>{t('uiHomeCreate')}</Button>} />
          </Suspense>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2 text-sm text-muted">
              <span data-testid="board-updated" data-name="board.updated">{updated}</span>
              <button type="button" data-name="board.how-button" onClick={() => setHow(true)} className="press min-h-12 px-2 font-semibold text-accent-text underline">{t('uiBoardHow')}</button>
            </div>
            {pickedKey && <h2 className="m-0 font-heading text-base font-black" data-testid="place-ranking" data-name="board.place-title">{t('uiPlaceRanking', { name: t(pickedKey) })}</h2>}
            {noRegion ? (
              <EmptyState name="board.no-region" text={t('uiBoardPickRegion')}>
                <Button name="board.region-pick-button" variant="accent" onClick={() => navigate('/region')}>{t('uiRegionPickCta')}</Button>
              </EmptyState>
            ) : regionGate && me.error ? <ErrorState error={me.error} onRetry={() => void me.refetch()} />
              : regionGate && me.isPending ? <Skeleton rows={5} />
              : board.isPending ? <Skeleton rows={5} /> : board.error ? <ErrorState error={board.error} onRetry={() => void board.refetch()} /> : board.data!.entries.length === 0 ? (
              <EmptyState name="board.empty" text={t('uiBoardNoResults')}>
                <Button name="board.create-button" variant="accent" onClick={() => navigate('/create')}>{t('uiHomeCreate')}</Button>
              </EmptyState>
            ) : (
              <Rows entries={board.data!.entries} category={category} />
            )}
            {board.data?.me && ownBoard && board.data.entries.length > 0 && <MyRank me={board.data.me} category={category} />}
          </>
        )}
      </Screen>
      <Sheet name="board.how-sheet" open={how} onOpenChange={setHow} title={t('uiBoardHow')}>
        {(['uiBoardHowPoints', 'uiBoardHowGifts', 'uiBoardHowTies', 'uiBoardHowPeriods'] as const).map((k) => <p key={k} data-name="board.how-line" className="m-0">{t(k)}</p>)}
      </Sheet>
    </>
  );
}
