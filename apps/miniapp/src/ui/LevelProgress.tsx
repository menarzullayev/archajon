import { LEVEL_AT, LEVEL_KEYS, levelOf, nextLevel, type Level } from '../flows/levels.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Key } from '../i18n/translate.ts';
import { BarProgress } from './Progress.tsx';

const STAGES: { level: Level; dot: string }[] = [{ level: 'plain', dot: 'bg-muted' }, { level: 'silver', dot: 'bg-[#cfe6ff]' }, { level: 'gold', dot: 'bg-accent' }, { level: 'diamond', dot: 'bg-[#8ff6ff]' }];
/** What the tree gains at a level (idea 7). */
const GAIN: Record<Exclude<Level, 'plain'>, Key> = { silver: 'uiStageSilver', gold: 'uiStageGold', diamond: 'uiStageDiamond' };

/** The tree's growth (silver 3, gold 10, diamond 25 friends): the four stages with the present one lit, the bar, the friends still needed and what the tree gains then. */
export function LevelProgress({ count, name }: { count: number; name?: string | undefined }) {
  const { t } = useI18n();
  const next = nextLevel(count);
  const now = STAGES.findIndex((s) => s.level === levelOf(count));
  return (
    <div className="flex w-full flex-col gap-2 text-start" data-testid="level-progress" data-name={name}>
      <ol data-name={name && `${name}-stages`} className="m-0 grid list-none grid-cols-4 gap-1 p-0">
        {STAGES.map((s, i) => (
          <li key={s.level} aria-current={i === now ? 'step' : undefined} className={`flex min-w-0 flex-col items-center gap-1 text-center text-xs font-bold ${i === now ? 'text-ink' : 'text-muted'}`}>
            <span aria-hidden className={`h-3.5 w-3.5 rounded-full ${i <= now ? s.dot : 'bg-surface-2'} ${i === now ? 'shadow-[0_0_12px_var(--c-glow)] ring-2 ring-accent' : ''}`} />
            <span className="max-w-full truncate">{t(LEVEL_KEYS[s.level])}</span>
          </li>
        ))}
      </ol>
      {next ? (
        <>
          <BarProgress name={name && `${name}-bar`} value={count} max={LEVEL_AT[next.level]} label={t('uiLevelProgress')} />
          <p data-name={name && `${name}-need`} className="m-0 font-bold text-ink">{t('uiAchProgress', { level: t(LEVEL_KEYS[next.level]), n: next.need })}</p>
          <p data-name={name && `${name}-reward`} className="m-0 text-sm text-muted">{t(GAIN[next.level])}</p>
        </>
      ) : <p data-name={name && `${name}-top`} className="m-0 font-semibold text-accent-text">{t('uiAchTop')}</p>}
    </div>
  );
}
