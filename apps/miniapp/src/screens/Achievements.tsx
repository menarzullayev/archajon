import { useI18n } from '../i18n/index.tsx';
import { useMyTree } from '../api/hooks.ts';
import { ApiFailure } from '../api/errors.ts';
import { asLevel, LEVEL_AT, LEVEL_KEYS, nextLevel, type Level } from '../flows/levels.ts';
import { TrophyArt } from '../ui/art.tsx';
import { Authed, Back } from '../ui/Authed.tsx';
import { Card } from '../ui/Card.tsx';
import { Icon } from '../ui/icons.tsx';
import { BarProgress } from '../ui/Progress.tsx';
import { Screen } from '../ui/Screen.tsx';
import { EmptyState, ErrorState, Skeleton } from '../ui/States.tsx';

const LEVELS: Level[] = ['plain', 'silver', 'gold', 'diamond'];

/** Stitch 21 + 36 (derived): tree levels from the friends who guessed. Streaks, marathon and badges need the API (API-GAPS.md #12). */
function Body() {
  const { t } = useI18n();
  const tree = useMyTree(true);
  if (tree.isPending) return <Skeleton />;
  if (tree.error instanceof ApiFailure && tree.error.code === 'NOT_FOUND') return <Screen title={t('uiAchTitle')}><EmptyState text={t('uiAchNeedTree')} /></Screen>;
  if (tree.error) return <ErrorState error={tree.error} onRetry={() => void tree.refetch()} />;
  const d = tree.data!, level = asLevel(d.level), n = d.guessCount, next = nextLevel(n);
  return (
    <Screen align="center" title={t('uiAchTitle')} art={<TrophyArt className="mt-2 h-28 w-28" />} hint={t('uiLevelNow', { level: t(LEVEL_KEYS[level]) })}>
      {next ? <div className="w-full text-start"><BarProgress value={n} max={LEVEL_AT[next.level]} label={t('uiAchProgress', { level: t(LEVEL_KEYS[next.level]), n: next.need })} /><p className="mt-2 mb-0 text-muted">{t('uiAchProgress', { level: t(LEVEL_KEYS[next.level]), n: next.need })}</p></div> : <p className="m-0 font-semibold text-accent-text">{t('uiAchTop')}</p>}
      <ul className="m-0 flex w-full flex-col gap-2 p-0 text-start">
        {LEVELS.map((l) => {
          const got = LEVELS.indexOf(l) <= LEVELS.indexOf(level);
          return <li key={l} className="list-none"><Card className="flex items-center gap-3 p-3"><Icon name={got ? 'checkCircle' : 'lock'} className={got ? 'text-success' : 'text-muted'} /><span className="min-w-0 flex-1 font-semibold">{t(LEVEL_KEYS[l])}</span>{l !== 'plain' && <span className="text-muted">{LEVEL_AT[l]}</span>}</Card></li>;
        })}
      </ul>
    </Screen>
  );
}
export function Achievements() { return <Authed><Back to="/profile" /><Body /></Authed>; }
