import { Star, TreeEvergreen, Trophy } from '@phosphor-icons/react';
import { useI18n } from '../i18n/index.tsx';
import { BaubleAvatar } from '../ui/art.tsx';
import { Chip } from '../ui/Chip.tsx';

/** Stitch 10 / 24 (night redesign 2026-12-20): the owner in a frosted card, "10 questions / Free" chips, and the best guessers in gold (real ornaments, best first). */
export function GuessIntroPanel({ owner, guessCount, ornaments }: { owner: string; guessCount: number; ornaments: { displayName: string; score: number }[] }) {
  const { t } = useI18n();
  const top = ornaments.slice(0, 3);
  return (
    <div data-name="guess-intro.panel" className="flex w-full flex-col gap-3 text-start">
      <div className="flex flex-wrap justify-center gap-2">
        <Chip name="guess-intro.questions-chip" icon="clock">{t('uiGuessTenQ')}</Chip>
        <Chip name="guess-intro.free-chip" icon="star">{t('uiGuessFree')}</Chip>
      </div>
      <div data-name="guess-intro.owner-card" className="glass-panel flex items-center gap-3 p-4">
        <BaubleAvatar regName="guess-intro.owner-avatar" name={owner} size={44} />
        <div className="min-w-0 flex-1">
          <p data-name="guess-intro.owner-name" className="m-0 truncate font-heading text-lg font-black">{owner}</p>
          <p data-name="guess-intro.owner-count" className="m-0 text-sm font-bold text-muted">{t('uiGuessCount', { n: guessCount })}</p>
        </div>
      </div>
      {top.length > 0 && (
        <section data-name="guess-intro.top" aria-label={t('uiGuessTop')} className="glass-panel flex flex-col gap-1 p-4">
          <h2 data-name="guess-intro.top-title" className="m-0 font-heading text-base font-black">{t('uiGuessTop')}</h2>
          <ol className="m-0 flex list-none flex-col gap-1 p-0">
            {top.map((o, i) => (
              <li key={`${i}:${o.displayName}`} data-name="guess-intro.top-item" className="flex items-center gap-3 py-1.5">
                {i === 0
                  ? <Trophy data-name="guess-intro.top-first-icon" size={22} weight="duotone" aria-hidden className="shrink-0 text-accent-text" />
                  : <Star data-name="guess-intro.top-other-icon" size={22} weight="duotone" aria-hidden className="shrink-0 text-mint" />}
                <span data-name="guess-intro.top-name" className="min-w-0 flex-1 truncate font-bold">{o.displayName}</span>
                <span data-name="guess-intro.top-score" className="font-heading text-2xl font-black tabular-nums text-accent-text">{o.score}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

/** Stitch 30 + idea 4: right under the score, the turn passes to the friend: make a tree, or send the one they have. The gold button is the screen's footer, so this card has none. */
export function GuessOfferCard({ owner, hasTree }: { owner: string; hasTree: boolean }) {
  const { t } = useI18n();
  return (
    <section data-name="guess-offer.card" className="glass-panel flex w-full flex-col items-center gap-2 p-5 text-center">
      <TreeEvergreen data-name="guess-offer.icon" size={36} weight="duotone" aria-hidden className="text-accent-text" />
      <h2 data-name="guess-offer.title" className="m-0 text-h4 font-black">{t('uiOfferTitle')}</h2>
      <p data-name="guess-offer.body" className="m-0 text-sm font-bold text-muted">{hasTree ? t('uiOfferSend', { name: owner }) : t('uiOfferAsk', { name: owner })}</p>
    </section>
  );
}
