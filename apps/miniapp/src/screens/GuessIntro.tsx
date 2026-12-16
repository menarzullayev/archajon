import { useI18n } from '../i18n/index.tsx';
import { Button } from '../ui/Button.tsx';
import { Card } from '../ui/Card.tsx';
import { Chip } from '../ui/Chip.tsx';
import { Icon } from '../ui/icons.tsx';

/** Stitch 10 / 24: owner card, "10 questions / Free" chips and the best guessers (real ornaments, best first). */
export function GuessIntroPanel({ owner, guessCount, ornaments }: { owner: string; guessCount: number; ornaments: { displayName: string; score: number }[] }) {
  const { t } = useI18n();
  const top = ornaments.slice(0, 3);
  return (
    <div className="flex w-full flex-col gap-3 text-start">
      <div className="flex flex-wrap justify-center gap-2">
        <Chip icon="clock">{t('uiGuessTenQ')}</Chip>
        <Chip icon="star">{t('uiGuessFree')}</Chip>
      </div>
      <Card className="flex items-center gap-3 p-4">
        <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-accent font-heading font-bold text-accent-ink">{owner.trim().charAt(0).toUpperCase() || '?'}</span>
        <div className="min-w-0 flex-1">
          <p className="m-0 truncate font-semibold">{owner}</p>
          <p className="m-0 text-sm text-muted">{t('uiGuessCount', { n: guessCount })}</p>
        </div>
      </Card>
      {top.length > 0 && (
        <section aria-label={t('uiGuessTop')} className="flex flex-col gap-2">
          <h2 className="text-h4">{t('uiGuessTop')}</h2>
          <ol className="m-0 flex list-none flex-col gap-2 p-0">
            {top.map((o, i) => (
              <li key={`${i}:${o.displayName}`} className="flex items-center gap-3 rounded-(--radius-base) border border-line bg-surface p-3">
                <Icon name={i === 0 ? 'trophy' : 'star'} className="text-accent-text" />
                <span className="min-w-0 flex-1 truncate">{o.displayName}</span>
                <span className="font-semibold">{o.score}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

/** Stitch 30: after finishing, invite the friend to make their own tree. */
export function GuessOfferCard({ onMake }: { onMake: () => void }) {
  const { t } = useI18n();
  return (
    <Card className="flex w-full flex-col items-center gap-2 p-5 text-center">
      <Icon name="tree" className="text-accent-text" />
      <h2 className="m-0 text-h4">{t('uiOfferTitle')}</h2>
      <p className="m-0 text-sm text-muted">{t('uiOfferBody')}</p>
      <Button variant="accent" icon="sparkles" onClick={onMake}>{t('uiMakeMine')}</Button>
    </Card>
  );
}
