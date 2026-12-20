import './TierMoment.css';
import { shareToStory, saveImage, treeLink } from '../../flows/share.ts';
import { useI18n } from '../../i18n/index.tsx';
import type { Key } from '../../i18n/translate.ts';
import type { CelebrateTier } from '../../tree/tiers.ts';
import { Button } from '../../ui/Button.tsx';

/** The one line of each tier moment (owner decision 33), in the seven languages of the shared dictionary. */
export const TIER_TEXT_KEYS: Record<CelebrateTier, Key> = {
  5: 'uiTier5',
  15: 'uiTier15',
  25: 'uiTier25',
  40: 'uiTier40',
};

/** The existing tree story picture with the tier line as its caption, when Telegram's story picker is unavailable. */
async function saveTierPicture(treeId: string, ownerName: string, title: string, text: string): Promise<void> {
  const link = treeLink(treeId);
  if (!link) return;
  try {
    const { renderShareImage } = await import('../../flows/shareImage.ts');
    const blob = await renderShareImage({ title: title || ownerName, ownerName, link, caption: text });
    await saveImage(blob, 'archajon-tree.png');
  } catch { /* no canvas or blocked: nothing else to do */ }
}

/** The owner's tier moment card: a centred glass card with the big number, the tier line and Story / Close. */
export function TierMoment({ tier, treeId, ownerName, title, onClose }: { tier: CelebrateTier; treeId: string; ownerName: string; title: string; onClose: () => void }) {
  const { t } = useI18n();
  const text = t(TIER_TEXT_KEYS[tier], { n: tier });
  const story = () => {
    const link = treeLink(treeId);
    if (!link) return;
    if (shareToStory(link, text) === 'shared') return;
    void saveTierPicture(treeId, ownerName, title, text);
  };
  return (
    <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center px-5">
      <section data-testid="tier-moment" data-name="tier-moment.sheet" role="dialog" aria-modal="false" aria-label={text}
        className="tier-moment pointer-events-auto w-full max-w-sm border border-white/20 bg-bg/70 p-6 text-center text-ink shadow-sheet backdrop-blur-xl">
        <p data-testid="tier-number" data-name="tier-moment.number" className="tier-moment-number m-0 font-heading leading-none font-black text-accent-text tabular-nums">{tier}</p>
        <p data-testid="tier-text" data-name="tier-moment.text" className="m-0 mt-3 font-heading text-xl leading-snug font-black">{text}</p>
        <div className="mt-5 flex flex-col gap-2">
          <Button name="tier-moment.story-button" variant="accent" icon="share" onClick={story}>{t('uiTierStory')}</Button>
          <Button name="tier-moment.close-button" variant="ghost" onClick={onClose}>{t('uiClose')}</Button>
        </div>
      </section>
    </div>
  );
}
