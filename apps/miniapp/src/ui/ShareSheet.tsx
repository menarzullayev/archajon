import { useI18n } from '../i18n/index.tsx';
import { canShareStory, copyText, shareToChat, shareToStory, treeLink } from '../flows/share.ts';
import { Button } from './Button.tsx';
import { Icon } from './icons.tsx';
import { useToast } from './Toast.tsx';

/** Telegram share + story where the client has them, always a copyable link (link field with Copy, as in Stitch 18). */
export function ShareSheet({ treeId, ownerName }: { treeId: string; ownerName: string }) {
  const { t } = useI18n();
  const toast = useToast();
  const link = treeLink(treeId);
  if (!link) return null; // no bot username configured: nothing valid to share
  const text = t('uiShareText', { name: ownerName });
  const copy = async () => { if (await copyText(link)) toast(t('uiCopied')); };
  return (
    <section aria-label={t('uiShare')} className="flex flex-col gap-3">
      <div className="flex items-center gap-2 rounded-(--radius-base) border border-line bg-surface p-1.5 ps-4">
        <Icon name="link" size={18} className="shrink-0 text-muted" />
        <input readOnly value={link} aria-label={t('uiCopyLink')} onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
        <Button variant="primary" icon="copy" className="!min-h-12 !w-auto !px-4 !text-sm" onClick={() => void copy()}>{t('uiCopyLink')}</Button>
      </div>
      <Button variant="accent" icon="share" onClick={() => { if (shareToChat(link, text) === 'unavailable') void copy(); }}>{t('uiShare')}</Button>
      {canShareStory() && <Button variant="ghost" icon="story" onClick={() => shareToStory(link, text)}>{t('uiShareStory')}</Button>}
    </section>
  );
}
