import '../styles/lazy.css';
import { useState } from 'react';
import { useI18n } from '../i18n/index.tsx';
import { useMyTree } from '../api/hooks.ts';
import { ApiFailure } from '../api/errors.ts';
import { asLevel, LEVEL_AT, LEVEL_KEYS, type Level } from '../flows/levels.ts';
import { store } from '../state/storage.ts';
import { TrophyArt } from '../ui/art.tsx';
import { Authed, Back } from '../ui/Authed.tsx';
import { Button } from '../ui/Button.tsx';
import { Card } from '../ui/Card.tsx';
import { Icon, type IconName } from '../ui/icons.tsx';
import { LevelProgress } from '../ui/LevelProgress.tsx';
import { Screen } from '../ui/Screen.tsx';
import { EmptyState, ErrorState, Skeleton } from '../ui/States.tsx';

const LEVELS: Level[] = ['plain', 'silver', 'gold', 'diamond'];
const ICON: Record<Level, IconName> = { plain: 'tree', silver: 'star', gold: 'trophy', diamond: 'sparkles' };
/** The last level the user saw celebrated; a higher level shows the celebration once. */
const SEEN_KEY = 'archajon.level-seen';

/** One achievement tile: unlocked tiles show the level icon, locked ones show friends so far out of the threshold. */
function Tile({ l, current, n }: { l: Level; current: Level; n: number }) {
  const { t } = useI18n();
  const got = LEVELS.indexOf(l) <= LEVELS.indexOf(current);
  return (
    <li className="list-none">
      <Card tone={got ? 'raised' : 'outline'} className="flex h-full flex-col items-center gap-2 p-3 text-center">
        <span className={`grid h-14 w-14 place-items-center rounded-full border-2 ${got ? 'border-accent text-accent-text' : 'border-line text-muted'}`}>
          <Icon name={got ? ICON[l] : 'lock'} size={28} />
        </span>
        <span className="font-heading font-bold">{t(LEVEL_KEYS[l])}</span>
        <span className="text-sm text-muted">{got ? t('uiAchUnlocked') : `${n}/${LEVEL_AT[l as Exclude<Level, 'plain'>]}`}</span>
      </Card>
    </li>
  );
}

/** Stitch 21: full-screen "new level" moment. Real data only: the level reached, friends count and progress to the next level. */
function LevelCelebration({ level, n, onClose }: { level: Level; n: number; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <section role="dialog" aria-modal="true" aria-label={t('uiAchCongrats')} className="fixed inset-0 z-50 flex flex-col items-center gap-5 overflow-y-auto bg-surface p-6 text-center text-ink">
      <div className="flex w-full justify-end">
        <button type="button" onClick={onClose} aria-label={t('uiClose')} className="press grid min-h-12 min-w-12 place-items-center">
          <Icon name="close" />
        </button>
      </div>
      <TrophyArt className="h-40 w-40" />
      <p className="m-0 text-sm font-bold uppercase tracking-wide text-accent-text">{t('uiAchCongrats')}</p>
      <h2 className="m-0 font-heading text-3xl font-bold">{t('uiAchNewLevel', { level: t(LEVEL_KEYS[level]) })}</h2>
      <p className="m-0 text-muted">{t('uiAchCelebrateBody', { n })}</p>
      <Card className="w-full"><LevelProgress count={n} /></Card>
      <Button onClick={onClose}>{t('uiContinue')}</Button>
    </section>
  );
}

/** Stitch 21 + 36 (derived): tree levels from the friends who guessed. Streaks, marathon and badges need the API (API-GAPS.md #12). */
function Body() {
  const { t } = useI18n();
  const tree = useMyTree(true);
  const [dismissed, setDismissed] = useState(false);
  if (tree.isPending) return <Skeleton />;
  if (tree.error instanceof ApiFailure && tree.error.code === 'NOT_FOUND') return <Screen title={t('uiAchTitle')}><EmptyState text={t('uiAchNeedTree')} /></Screen>;
  if (tree.error) return <ErrorState error={tree.error} onRetry={() => void tree.refetch()} />;
  const d = tree.data!, level = asLevel(d.level), n = d.guessCount;
  const fresh = level !== 'plain' && LEVELS.indexOf(level) > LEVELS.indexOf(asLevel(store.get(SEEN_KEY) ?? 'plain'));
  if (fresh && !dismissed) return <LevelCelebration level={level} n={n} onClose={() => { store.set(SEEN_KEY, level); setDismissed(true); }} />;
  return (
    <Screen align="center" title={t('uiAchTitle')} art={<TrophyArt className="mt-2 h-28 w-28" />} hint={t('uiLevelNow', { level: t(LEVEL_KEYS[level]) })}>
      <LevelProgress count={n} />
      <ul className="m-0 grid w-full grid-cols-2 gap-3 p-0">
        {LEVELS.map((l) => <Tile key={l} l={l} current={level} n={n} />)}
      </ul>
    </Screen>
  );
}
export function Achievements() { return <Authed><Back to="/profile" /><Body /></Authed>; }
