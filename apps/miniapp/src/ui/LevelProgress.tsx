import { LEVEL_AT, LEVEL_KEYS, nextLevel } from '../flows/levels.ts';
import { useI18n } from '../i18n/index.tsx';
import { BarProgress } from './Progress.tsx';

/** Progress to the next tree level (silver 3, gold 10, diamond 25 friends): bar, friends still needed and what the next level changes. */
export function LevelProgress({ count, name }: { count: number; name?: string | undefined }) {
  const { t } = useI18n();
  const next = nextLevel(count);
  if (!next) return <p data-name={name && `${name}-top`} className="m-0 font-semibold text-accent-text">{t('uiAchTop')}</p>;
  const level = t(LEVEL_KEYS[next.level]);
  return (
    <div className="w-full text-start" data-testid="level-progress" data-name={name}>
      <BarProgress name={name && `${name}-bar`} value={count} max={LEVEL_AT[next.level]} label={t('uiLevelProgress')} />
      <p data-name={name && `${name}-need`} className="mt-2 mb-0 text-muted">{t('uiAchProgress', { level, n: next.need })}</p>
      <p data-name={name && `${name}-reward`} className="m-0 text-sm text-muted">{t('uiNextReward', { level })}</p>
    </div>
  );
}
