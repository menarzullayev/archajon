import { useState } from 'react';
import { useI18n } from '../i18n/index.tsx';
import { canShareStory, copyText, shareToChat, shareToStory, treeLink } from '../flows/share.ts';
import { Button } from './Button.tsx';

/** Telegram share + story where the client has them, always a copyable link. */
export function ShareSheet({ treeId, ownerName }: { treeId: string; ownerName: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const link = treeLink(treeId);
  if (!link) return null; // no bot username configured: nothing valid to share
  const text = t('uiShareText', { name: ownerName });
  const copy = async () => { if (await copyText(link)) setCopied(true); };
  return (
    <section aria-label={t('uiShare')} className="flex flex-col gap-2">
      <Button variant="accent" onClick={() => { if (shareToChat(link, text) === 'unavailable') void copy(); }}>{t('uiShare')}</Button>
      {canShareStory() && <Button variant="ghost" onClick={() => shareToStory(link, text)}>{t('uiShareStory')}</Button>}
      <div className="flex gap-2">
        <input readOnly value={link} aria-label={t('uiCopyLink')} onFocus={(e) => e.currentTarget.select()} className="min-h-12 min-w-0 flex-1 rounded-(--radius-base) border border-line bg-surface px-3 text-sm" />
        <Button variant="ghost" className="!w-auto" onClick={() => void copy()}>{t('uiCopyLink')}</Button>
      </div>
      <p role="status" className="m-0 min-h-5 text-sm text-muted">{copied ? t('uiCopied') : ''}</p>
    </section>
  );
}
