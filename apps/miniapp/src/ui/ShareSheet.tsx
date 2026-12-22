import '../styles/lazy.css';
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { useI18n } from '../i18n/index.tsx';
import { STORY_PLATFORMS } from '../flows/storyGuide.ts';
import { api } from '../api/index.ts';
import { useMyTree } from '../api/hooks.ts';
import { unwrap } from '../api/client.ts';
import { canShareStory, copyText, saveImage, sharePrepared, shareToChannel, shareToChat, shareToGreeting, shareToStory, shareToVideo, treeLink } from '../flows/share.ts';
import { Button } from './Button.tsx';
import { Icon, type IconName } from './icons.tsx';
import { useToast } from './Toast.tsx';

const QrCode = lazy(() => import('./QrCode.tsx')); // the QR library is its own chunk: it loads when a share sheet opens

/** Stitch 19: preview card, six share tiles (Telegram, Story, link, QR, channel, picture), link field with copy, QR block, gold primary CTA.
 *  `quiet`: the send button is a glass secondary instead (the guess result has its own gold primary button). */
export function ShareSheet({ treeId, ownerName, title, quiet = false }: { treeId: string; ownerName: string; title?: string; quiet?: boolean }) {
  const { t } = useI18n();
  const toast = useToast();
  const link = treeLink(treeId);
  const [busy, setBusy] = useState(false);
  const [picture, setPicture] = useState<string | null>(null);
  useEffect(() => () => { if (picture) URL.revokeObjectURL(picture); }, [picture]);
  // idea 12: the owner's prepared message is fetched when the sheet opens, so the tap calls Telegram's share at once
  const [prepared, setPrepared] = useState<string | null>(null);
  // idea 32: the archa number goes into the story guide only when the owner has switched it on (findNumber set)
  const mine = useMyTree(true).data;
  const number = mine && mine.id === treeId ? mine.findNumber : null;
  useEffect(() => {
    if (!link) return;
    let live = true;
    void unwrap(api.POST('/v1/trees/{id}/prepared-share', { params: { path: { id: treeId } }, body: { link } }))
      .then((r) => { if (live) setPrepared(r.id); }, () => undefined);
    return () => { live = false; };
  }, [treeId, link]);
  if (!link) return null; // no bot username configured: nothing valid to share
  const text = t('uiShareText', { name: ownerName });
  const copy = async () => { if (await copyText(link)) toast(t('uiCopied')); };
  // idea 23: the person's stored card video, fetched when the sheet opens (the tap must call Telegram's share at once); none = the card flow
  const [preparedVideo, setPreparedVideo] = useState<string | null>(null);
  useEffect(() => {
    if (!link) return;
    let live = true;
    void unwrap(api.POST('/v1/trees/{id}/prepared-share', { params: { path: { id: treeId } }, body: { link, kind: 'video' } }))
      .then((r) => { if (live) setPreparedVideo(r.id); }, () => undefined);
    return () => { live = false; };
  }, [treeId, link]);
  const videoTile = () => { if (!(preparedVideo && sharePrepared(preparedVideo))) shareToVideo(); };
  const sendChat = () => {
    if (prepared && sharePrepared(prepared)) return;
    if (shareToChat(link, text) === 'unavailable') void copy();
  };
  const makePicture = async () => {
    setBusy(true);
    try {
      const { renderShareImage } = await import('../flows/shareImage.ts');
      const blob = await renderShareImage({ title: title || ownerName, ownerName, link, caption: text });
      setPicture(URL.createObjectURL(blob));
      if ((await saveImage(blob, 'archajon-tree.png')) !== 'preview') toast(t('uiShareImageSaved'), 'success');
    } catch { toast(t('uiShareImageFail'), 'error'); } finally { setBusy(false); }
  };
  const showQr = () => document.getElementById('share-qr')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  return (
    <section data-name="share.section" aria-label={t('uiShare')} className="flex flex-col gap-4">
      <div data-name="share.preview-card" className="flex items-center gap-3 rounded-(--radius-base) border border-line bg-surface p-3">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-(--radius-base) bg-bg">
          <Icon data-name="share.preview-icon" name="tree" size={32} className="text-accent" />
        </div>
        <div className="flex min-w-0 flex-col">
          <p data-name="share.preview-title" className="m-0 truncate font-heading text-base font-bold">{title || ownerName}</p>
          <p data-name="share.preview-text" className="m-0 truncate text-sm text-muted">{text}</p>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-x-2 gap-y-4">
        <Tile name="share.telegram-tile" icon="share" label={t('uiShareTelegram')} onClick={sendChat} />
        <Tile name="share.story-tile" icon="story" label={t('uiShareStory')} disabled={!canShareStory()} onClick={() => shareToStory(link, text)} />
        <Tile name="share.link-tile" icon="link" label={t('uiCopyLink')} onClick={() => void copy()} />
        <Tile name="share.qr-tile" glyph={<QrGlyph />} label={t('uiShareQr')} onClick={showQr} />
        <Tile name="share.channel-tile" icon="globe" label={t('uiShareChannel')} onClick={() => { if (shareToChannel(link, text) === 'unavailable') void copy(); }} />
        <Tile name="share.video-tile" icon="sparkles" label={t('uiShareVideo')} onClick={videoTile} />
        <Tile name="share.greeting-tile" icon="mail" label={t('uiShareGreeting')} onClick={() => shareToGreeting()} />
        <Tile name="share.image-tile" icon="story" label={t('uiShareImage')} busy={busy} onClick={() => void makePicture()} />
      </div>

      <div className="flex flex-col gap-2 rounded-(--radius-base) border border-line bg-surface p-3">
        <div className="flex items-center gap-2">
          <input data-name="share.link-input" readOnly value={link} aria-label={t('uiCopyLink')} onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
          <Button name="share.copy-button" variant="primary" icon="copy" className="!min-h-10 !w-auto !px-3 !text-sm" onClick={() => void copy()}>{t('uiCopyLink')}</Button>
        </div>
      </div>

      <figure data-name="share.qr-block" id="share-qr" className="m-0 flex flex-col items-center gap-2">
        <figcaption data-name="share.qr-title" className="text-h4">{t('uiShareQr')}</figcaption>
        <Suspense fallback={<div aria-hidden className="mx-auto h-44 w-44" />}><QrCode value={link} label={t('uiShareQrAlt')} /></Suspense>
      </figure>

      {picture && (
        <figure data-name="share.picture-block" className="m-0 flex flex-col items-center gap-2">
          <img data-name="share.picture-image" src={picture} alt={t('uiShareImage')} className="max-h-72 rounded-(--radius-base)" />
          <figcaption data-name="share.picture-ready" className="text-sm text-muted">{t('uiShareImageReady')}</figcaption>
        </figure>
      )}
      <p data-name="share.image-hint" className="m-0 text-sm text-muted">{t('uiShareImageHint')}</p>
      <section data-name="share.guide-section" aria-label={t('uiGuideTitle')} className="flex flex-col gap-3 rounded-(--radius-base) border border-line bg-surface p-3">
        <h3 data-name="share.guide-title" className="m-0 font-heading text-base font-bold">{t('uiGuideTitle')}</h3>
        <p data-name="share.guide-intro" className="m-0 text-sm text-muted">{t('uiGuideIntro')}</p>
        {number ? <p data-name="share.guide-number" className="m-0 text-sm font-semibold">{t('uiGuideNumber', { n: number })}</p> : null}
        {STORY_PLATFORMS.map((p) => (
          <div key={p.id} data-name={`share.guide-${p.id}`} className="flex flex-col gap-1">
            <p className="m-0 text-sm font-semibold">{p.name}</p>
            <ol className="m-0 flex list-decimal flex-col gap-1 ps-5 text-sm">
              {p.steps.map((k) => <li key={k}>{t(k)}</li>)}
            </ol>
          </div>
        ))}
      </section>

      {quiet
        ? <Button name="share.send-button" variant="ghost" icon="share" className="glass-chip" onClick={sendChat}>{t('uiShareSend')}</Button>
        : <Button name="share.send-button-gold" variant="accent" icon="share" onClick={sendChat}>{t('uiShareSend')}</Button>}
    </section>
  );
}

function Tile({ name, icon, glyph, label, onClick, disabled, busy }: { name: string; icon?: IconName; glyph?: ReactNode; label: string; onClick: () => void; disabled?: boolean; busy?: boolean }) {
  return (
    <button type="button" data-name={name} aria-label={label} disabled={disabled || busy} onClick={onClick} className="press flex min-w-0 flex-col items-center gap-2 disabled:opacity-40">
      <span className="flex h-14 w-14 items-center justify-center rounded-full border border-line bg-surface text-accent">
        {busy ? <span aria-hidden className="h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent" /> : glyph ?? (icon && <Icon name={icon} size={24} />)}
      </span>
      <span className="w-full truncate text-center text-sm font-medium">{label}</span>
    </button>
  );
}

function QrGlyph() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><path d="M14 14h3v3h-3zM20 14v.01M14 20h3M20 17v3" />
    </svg>
  );
}
