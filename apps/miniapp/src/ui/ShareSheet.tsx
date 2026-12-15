import { lazy, Suspense, useEffect, useState } from 'react';
import { useI18n } from '../i18n/index.tsx';
import { canShareStory, copyText, saveImage, shareToChannel, shareToChat, shareToStory, treeLink } from '../flows/share.ts';
import { Button } from './Button.tsx';
import { Icon } from './icons.tsx';
import { useToast } from './Toast.tsx';

const QrCode = lazy(() => import('./QrCode.tsx')); // the QR library is its own chunk: it loads when a share sheet opens

/** Telegram share, channel post, story, QR code and a downloadable picture where the client has them; always a copyable link (link field with Copy, as in Stitch 18). */
export function ShareSheet({ treeId, ownerName, title }: { treeId: string; ownerName: string; title?: string }) {
  const { t } = useI18n();
  const toast = useToast();
  const link = treeLink(treeId);
  const [busy, setBusy] = useState(false);
  const [picture, setPicture] = useState<string | null>(null);
  useEffect(() => () => { if (picture) URL.revokeObjectURL(picture); }, [picture]);
  if (!link) return null; // no bot username configured: nothing valid to share
  const text = t('uiShareText', { name: ownerName });
  const copy = async () => { if (await copyText(link)) toast(t('uiCopied')); };
  const makePicture = async () => {
    setBusy(true);
    try {
      const { renderShareImage } = await import('../flows/shareImage.ts');
      const blob = await renderShareImage({ title: title || ownerName, ownerName, link, caption: text });
      setPicture(URL.createObjectURL(blob));
      if ((await saveImage(blob, 'archajon-tree.png')) !== 'preview') toast(t('uiShareImageSaved'), 'success');
    } catch { toast(t('uiShareImageFail'), 'error'); } finally { setBusy(false); }
  };
  return (
    <section aria-label={t('uiShare')} className="flex flex-col gap-3">
      <div className="flex items-center gap-2 rounded-(--radius-base) border border-line bg-surface p-1.5 ps-4">
        <Icon name="link" size={18} className="shrink-0 text-muted" />
        <input readOnly value={link} aria-label={t('uiCopyLink')} onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
        <Button variant="primary" icon="copy" className="!min-h-12 !w-auto !px-4 !text-sm" onClick={() => void copy()}>{t('uiCopyLink')}</Button>
      </div>
      <Button variant="accent" icon="share" onClick={() => { if (shareToChat(link, text) === 'unavailable') void copy(); }}>{t('uiShare')}</Button>
      <Button variant="ghost" icon="share" onClick={() => { if (shareToChannel(link, text) === 'unavailable') void copy(); }}>{t('uiShareChannel')}</Button>
      {canShareStory() && <Button variant="ghost" icon="story" onClick={() => shareToStory(link, text)}>{t('uiShareStory')}</Button>}
      <Button variant="ghost" icon="story" busy={busy} onClick={() => void makePicture()}>{t('uiShareImage')}</Button>
      {picture && (
        <figure className="m-0 flex flex-col items-center gap-2">
          <img src={picture} alt={t('uiShareImage')} className="max-h-72 rounded-(--radius-base)" />
          <figcaption className="text-sm text-muted">{t('uiShareImageReady')}</figcaption>
        </figure>
      )}
      <p className="m-0 text-sm text-muted">{t('uiShareImageHint')}</p>
      <h3 className="m-0 text-h4">{t('uiShareQr')}</h3>
      <Suspense fallback={<div aria-hidden className="mx-auto h-44 w-44" />}><QrCode value={link} label={t('uiShareQrAlt')} /></Suspense>
    </section>
  );
}
