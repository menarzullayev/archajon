import { useState } from 'react';
import { canShareStory, copyText, shareToChat, shareToStory, treeLink } from '../../flows/share.ts';
import { useI18n } from '../../i18n/index.tsx';
import { Tree } from '../../tree/Tree.tsx';
import { Button } from '../../ui/Button.tsx';
import { Icon } from '../../ui/icons.tsx';
import { Screen } from '../../ui/Screen.tsx';
import { Sheet } from '../../ui/Sheet.tsx';
import { ShareSheet } from '../../ui/ShareSheetLazy.tsx';
import { useToast } from '../../ui/Toast.tsx';
import { Tile } from './Tile.tsx';

/** "Archa tayyor" (Stitch 18): shown once after the first tree is created; link + copy, Story / QR / Share tiles, send CTA, view tree. */
export function TreeReady({ treeId, ownerName, title, onDone }: { treeId: string; ownerName: string; title: string; onDone: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [qr, setQr] = useState(false);
  const link = treeLink(treeId);
  const text = t('uiShareText', { name: ownerName });
  const copy = async () => { if (link && (await copyText(link))) toast(t('uiCopied')); };
  const send = () => { if (link && shareToChat(link, text) === 'unavailable') void copy(); };
  return (
    <>
      <Screen name="tree-ready" align="center" title={t('uiReadyTitle')} hint={t('uiReadyHint')} art={<Tree ornaments={[]} />}
        footer={<>{link && <Button name="tree-ready.share-button" variant="accent" icon="share" onClick={send}>{t('uiShare')}</Button>}<Button name="tree-ready.view-button" variant="text" onClick={onDone}>{t('uiReadyView')}</Button></>}>
        {link && (
          <div className="flex w-full flex-col gap-3 text-start">
            <div className="flex items-center gap-2 rounded-(--radius-base) border border-line bg-surface p-1.5 ps-4">
              <Icon name="link" size={18} className="shrink-0 text-muted" />
              <input data-name="tree-ready.link-input" readOnly value={link} aria-label={t('uiCopyLink')} onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
              <Button name="tree-ready.copy-button" variant="primary" icon="copy" className="!min-h-12 !w-auto !px-4 !text-sm" onClick={() => void copy()}>{t('uiCopyLink')}</Button>
            </div>
            <div className="flex gap-2">
              <Tile name="tree-ready.story-tile" icon="story" label={t('uiShareStory')} onClick={() => { if (canShareStory()) shareToStory(link, text); else setQr(true); }} />
              <Tile name="tree-ready.qr-tile" icon="link" label={t('uiShareQr')} onClick={() => setQr(true)} />
              <Tile name="tree-ready.share-tile" icon="share" label={t('uiShareShort')} onClick={send} />
            </div>
          </div>
        )}
      </Screen>
      <Sheet name="tree-ready.share-sheet" open={qr} onOpenChange={setQr} title={t('uiShare')}><ShareSheet treeId={treeId} ownerName={ownerName} title={title} /></Sheet>
    </>
  );
}
