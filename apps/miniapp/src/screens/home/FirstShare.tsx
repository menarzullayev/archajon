import { canShareStory, copyText, shareToChat, shareToStory, treeLink } from '../../flows/share.ts';
import { useI18n } from '../../i18n/index.tsx';
import { Button } from '../../ui/Button.tsx';
import { Card } from '../../ui/Card.tsx';
import { Icon, type IconName } from '../../ui/icons.tsx';
import { useToast } from '../../ui/Toast.tsx';

/** Empty state with nobody having guessed yet (Stitch 22): title, hint, 3 numbered steps that act, invite CTA. */
export function FirstShare({ treeId, ownerName, onMore }: { treeId: string; ownerName: string; onMore: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const link = treeLink(treeId);
  const text = t('uiShareText', { name: ownerName });
  const copy = async () => { if (link && (await copyText(link))) toast(t('uiCopied')); };
  const send = () => { if (link && shareToChat(link, text) === 'unavailable') void copy(); };
  const story = () => { if (link && canShareStory()) shareToStory(link, text); else onMore(); };
  const steps: [string, IconName, () => void][] = [[t('uiHomeEmpty1'), 'copy', () => void copy()], [t('uiHomeEmpty2'), 'share', send], [t('uiHomeEmpty3'), 'story', story]];
  return (
    <section data-name="first-share.section" className="flex flex-col gap-3 text-center">
      <h2 data-name="first-share.title" className="m-0 text-h4">{t('uiHomeEmptyTitle')}</h2>
      <p data-name="first-share.hint" className="m-0 text-muted">{t('uiNoGuesses')}</p>
      <Card name="first-share.steps-card" className="flex flex-col gap-2 p-2">
        <ol className="m-0 flex list-none flex-col gap-2 p-0 text-start">
          {steps.map(([label, icon, run], i) => (
            <li key={icon}>
              <button type="button" data-name={`first-share.step-${icon}`} onClick={run} className="press flex min-h-14 w-full items-center gap-3 rounded-(--radius-base) bg-surface-2 px-3 text-start font-semibold">
                <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-primary text-sm">{i + 1}</span>
                <span className="min-w-0 flex-1">{label}</span>
                <Icon name={icon} className="shrink-0 text-muted" size={20} />
              </button>
            </li>
          ))}
        </ol>
      </Card>
      <Button name="first-share.invite-button" variant="accent" icon="share" onClick={onMore}>{t('uiTasksInvite')}</Button>
    </section>
  );
}
