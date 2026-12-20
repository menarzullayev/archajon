import '../styles/lazy.css';
import { Diamond, LockKey, Star, TreeEvergreen, Trophy, type Icon as PhosphorIcon } from '@phosphor-icons/react';
import { useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router';
import { useI18n } from '../i18n/index.tsx';
import { useMyTree } from '../api/hooks.ts';
import { ApiFailure } from '../api/errors.ts';
import { asLevel, LEVEL_AT, LEVEL_KEYS, type Level } from '../flows/levels.ts';
import { store } from '../state/storage.ts';
import { TrophyArt } from '../ui/art.tsx';
import { Authed, Back } from '../ui/Authed.tsx';
import { Button } from '../ui/Button.tsx';
import { Icon } from '../ui/icons.tsx';
import { LevelProgress } from '../ui/LevelProgress.tsx';
import { Screen } from '../ui/Screen.tsx';
import { EmptyState, ErrorState, Skeleton } from '../ui/States.tsx';

const LEVELS: Level[] = ['plain', 'silver', 'gold', 'diamond'];
// one Phosphor duotone icon per level (decision 36): the tree, the star, the trophy, the diamond
const ICON: Record<Level, PhosphorIcon> = { plain: TreeEvergreen, silver: Star, gold: Trophy, diamond: Diamond };
/** The last level the user saw celebrated; a higher level shows the celebration once. */
const SEEN_KEY = 'archajon.level-seen';
/** Each tile comes in a little after the one above (capped, so the grid does not wait). */
const rowIn = (i: number): CSSProperties => ({ animationDelay: `${Math.min(i, 6) * 60}ms` });

/** One achievement tile: an earned level glows gold with its icon; a locked one is dimmed behind a lock and shows friends so far out of the threshold. */
function Tile({ l, current, n, index }: { l: Level; current: Level; n: number; index: number }) {
  const { t } = useI18n();
  const got = LEVELS.indexOf(l) <= LEVELS.indexOf(current);
  const Glyph = got ? ICON[l] : LockKey;
  // a locked tile never shows more friends than its goal, even when the level lags the count (the screen said "5/3")
  const goal = LEVEL_AT[l as Exclude<Level, 'plain'>];
  return (
    <li className="page-in list-none" style={rowIn(index)}>
      <div data-name="achievements.tile" className={`glass-panel flex h-full flex-col items-center gap-2 p-3 text-center ${got ? 'achv-got' : ''}`}>
        <span className={`grid h-16 w-16 place-items-center rounded-full ${got ? 'reward-disc border-2 border-accent text-accent-text' : 'border border-line text-muted'}`}>
          <Glyph data-name="achievements.tile-icon" size={got ? 34 : 26} weight="duotone" aria-hidden className={got ? undefined : 'opacity-70'} />
        </span>
        <span data-name="achievements.tile-name" className="font-heading font-bold">{t(LEVEL_KEYS[l])}</span>
        <span data-name="achievements.tile-state" className={`text-sm ${got ? 'font-bold text-accent-text' : 'text-muted'}`}>{got ? t('uiAchUnlocked') : `${Math.min(n, goal)}/${goal}`}</span>
      </div>
    </li>
  );
}

/** Stitch 21: full-screen "new level" moment. Real data only: the level reached, friends count and progress to the next level. */
function LevelCelebration({ level, n, onClose }: { level: Level; n: number; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <section role="dialog" aria-modal="true" data-name="achievements.celebration-sheet" aria-label={t('uiAchCongrats')} className="night-cover fixed inset-0 z-50 flex flex-col items-center gap-5 overflow-y-auto p-6 text-center text-ink">
      <div className="flex w-full justify-end">
        <button type="button" data-name="achievements.celebration-close-button" onClick={onClose} aria-label={t('uiClose')} className="press grid min-h-12 min-w-12 place-items-center">
          <Icon name="close" />
        </button>
      </div>
      <TrophyArt name="achievements.celebration-art" className="h-40 w-40" />
      <p data-name="achievements.celebration-congrats" className="m-0 text-sm font-bold uppercase tracking-wide text-accent-text">{t('uiAchCongrats')}</p>
      <h2 data-name="achievements.celebration-title" className="m-0 font-heading text-3xl font-black">{t('uiAchNewLevel', { level: t(LEVEL_KEYS[level]) })}</h2>
      <p data-name="achievements.celebration-body" className="m-0 text-muted">{t('uiAchCelebrateBody', { n })}</p>
      <section data-name="achievements.celebration-progress-card" className="glass-panel w-full p-4"><LevelProgress name="achievements.celebration-progress" count={n} /></section>
      <Button name="achievements.celebration-continue-button" variant="accent" onClick={onClose}>{t('uiContinue')}</Button>
    </section>
  );
}

/** Decision 91: a person without a tree sees the level tiles from the start (Oddiy open, the rest locked at their goal) and the way to the first tree. */
function NoTree() {
  const { t } = useI18n();
  const navigate = useNavigate();
  return (
    <Screen name="achievements-empty" align="center" title={t('uiAchTitle')} art={<span aria-hidden data-name="achievements-empty.art" className="reward-disc grid h-24 w-24 place-items-center rounded-full text-accent-text"><Trophy size={46} weight="duotone" /></span>} hint={t('uiAchHint')}
      footer={<Button name="achievements-empty.create-button" variant="accent" onClick={() => navigate('/create')}>{t('uiHomeCreate')}</Button>}>
      <ul data-name="achievements-empty.tiles" className="m-0 grid w-full grid-cols-2 gap-3 p-0">
        {LEVELS.map((l, i) => <Tile key={l} l={l} current="plain" n={0} index={i} />)}
      </ul>
    </Screen>
  );
}

/** Stitch 21 + 36 (derived): tree levels from the friends who guessed. Streaks, marathon and badges need the API (API-GAPS.md #12). */
function Body() {
  const { t } = useI18n();
  const tree = useMyTree(true);
  const [dismissed, setDismissed] = useState(false);
  if (tree.isPending) return <Skeleton />;
  if (tree.error instanceof ApiFailure && tree.error.code === 'NOT_FOUND') return <NoTree />;
  if (tree.error) return <ErrorState error={tree.error} onRetry={() => void tree.refetch()} />;
  const d = tree.data!, level = asLevel(d.level), n = d.guessCount;
  const fresh = level !== 'plain' && LEVELS.indexOf(level) > LEVELS.indexOf(asLevel(store.get(SEEN_KEY) ?? 'plain'));
  if (fresh && !dismissed) return <LevelCelebration level={level} n={n} onClose={() => { store.set(SEEN_KEY, level); setDismissed(true); }} />;
  const earned = LEVELS.indexOf(level) + 1;
  return (
    <Screen name="achievements" align="center" title={t('uiAchTitle')} art={<span aria-hidden data-name="achievements.art" className="reward-disc grid h-24 w-24 place-items-center rounded-full text-accent-text"><Trophy size={46} weight="duotone" /></span>} hint={t('uiLevelNow', { level: t(LEVEL_KEYS[level]) })}>
      <p data-name="achievements.count" className="m-0 font-heading text-3xl leading-none font-black text-accent-text"><span className="ltr-iso" data-testid="achievements-count">{earned}/{LEVELS.length}</span></p>
      <section data-name="achievements.progress-card" className="glass-panel w-full p-4"><LevelProgress name="achievements.progress" count={n} /></section>
      <ul data-name="achievements.tiles" className="m-0 grid w-full grid-cols-2 gap-3 p-0">
        {LEVELS.map((l, i) => <Tile key={l} l={l} current={level} n={n} index={i} />)}
      </ul>
    </Screen>
  );
}
export function Achievements() { return <Authed><Back to="/profile" /><Body /></Authed>; }
