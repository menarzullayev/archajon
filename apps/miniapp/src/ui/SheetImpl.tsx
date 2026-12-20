import '../styles/lazy.css';
import * as Dialog from '@radix-ui/react-dialog';
import type { ReactNode } from 'react';
import { useI18n } from '../i18n/index.tsx';

/** Bottom sheet on Radix Dialog: focus trap, Esc, scrim tap, labelled title. Slides in 300 ms (instant under reduced motion). */
export function Sheet({ name, open, onOpenChange, title, description, children, footer, glass = false }: { name?: string | undefined; open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; children: ReactNode; footer?: ReactNode; glass?: boolean }) {
  const { t } = useI18n();
  // `glass`: the frosted night sheet of the points screens (owner decision 36); the default is the solid sheet
  const surface = glass ? 'glass-sheet' : 'bg-surface-2';
  // decision 51: `name` is the sheet itself (`gate.sheet`); its title is `<name>-title`, the close button `<name>-close`
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="sheet-overlay fixed inset-0 z-40 bg-scrim" />
        {footer ? (
          <Dialog.Content data-name={name} className={`sheet-content pb-safe fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[88%] max-w-md flex-col gap-3 rounded-t-(--radius-sheet) pt-3 shadow-sheet ${surface}`}>
            <div aria-hidden className="mx-auto h-1 w-10 shrink-0 rounded-full bg-line" />
            <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 [&>*]:shrink-0">
              <Dialog.Title data-name={name && `${name}-title`} className="font-heading text-h4 font-bold">{title}</Dialog.Title>
              {description ? <Dialog.Description className="m-0 text-muted">{description}</Dialog.Description> : <Dialog.Description className="sr-only">{title}</Dialog.Description>}
              {children}
            </div>
            <div className="flex shrink-0 flex-col gap-1 px-5 pb-4">
              {footer}
              <Dialog.Close data-name={name && `${name}-close`} className="press min-h-11 rounded-(--radius-base) font-semibold text-muted">{t('uiClose')}</Dialog.Close>
            </div>
          </Dialog.Content>
        ) : (<Dialog.Content data-name={name} className={`sheet-content pb-safe fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[88%] max-w-md flex-col gap-3 overflow-y-auto [&>*]:shrink-0 rounded-t-(--radius-sheet) px-5 pt-3 pb-6 shadow-sheet ${surface}`}>
          <div aria-hidden className="mx-auto h-1 w-10 rounded-full bg-line" />
          <Dialog.Title data-name={name && `${name}-title`} className="font-heading text-h4 font-bold">{title}</Dialog.Title>
          {description ? <Dialog.Description className="m-0 text-muted">{description}</Dialog.Description> : <Dialog.Description className="sr-only">{title}</Dialog.Description>}
          {children}
          <Dialog.Close data-name={name && `${name}-close`} className="press min-h-12 rounded-(--radius-base) font-semibold text-muted">{t('uiClose')}</Dialog.Close>
        </Dialog.Content>)}
      </Dialog.Portal>
    </Dialog.Root>
  );
}
