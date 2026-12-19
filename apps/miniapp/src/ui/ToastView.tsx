import '../styles/lazy.css';
import * as RadixToast from '@radix-ui/react-toast';
import { Icon, type IconName } from './icons.tsx';
import type { ToastItem, ToastTone } from './Toast.tsx';

/** Radix Toast renders only once a toast is on screen: the provider below keeps the entry chunk free of it. */
export function ToastView({ items, onDismiss }: { items: ToastItem[]; onDismiss: (id: number) => void }) {
  const icon: Record<ToastTone, IconName> = { success: 'checkCircle', error: 'alert' };
  return (
    <RadixToast.Provider duration={2600} swipeDirection="down">
      {items.map((i) => (
        <RadixToast.Root key={i.id} onOpenChange={(o) => { if (!o) onDismiss(i.id); }} className="toast-root flex items-center gap-3 rounded-(--radius-base) border border-line bg-surface-2 px-4 py-3 text-ink shadow-sheet">
          <Icon name={icon[i.tone]} className={i.tone === 'success' ? 'text-success' : 'text-danger'} />
          <RadixToast.Description className="m-0 min-w-0 flex-1">{i.text}</RadixToast.Description>
        </RadixToast.Root>
      ))}
      <RadixToast.Viewport className="pb-safe fixed inset-x-0 bottom-24 z-[60] mx-auto flex w-full max-w-md list-none flex-col gap-2 px-5 outline-none" />
    </RadixToast.Provider>
  );
}
