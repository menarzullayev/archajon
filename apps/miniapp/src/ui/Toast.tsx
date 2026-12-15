import * as RadixToast from '@radix-ui/react-toast';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { Icon, type IconName } from './icons.tsx';

type Tone = 'success' | 'error';
interface Item { id: number; text: string; tone: Tone }
const Ctx = createContext<(text: string, tone?: Tone) => void>(() => undefined);
/** `const toast = useToast(); toast('Copied')`. One provider at the app root (Shell). */
export const useToast = () => useContext(Ctx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Item[]>([]);
  const push = useCallback((text: string, tone: Tone = 'success') => setItems((x) => [...x.slice(-1), { id: Date.now() + Math.random(), text, tone }]), []);
  const value = useMemo(() => push, [push]);
  const icon: Record<Tone, IconName> = { success: 'checkCircle', error: 'alert' };
  return (
    <Ctx.Provider value={value}>
      <RadixToast.Provider duration={2600} swipeDirection="down">
        {children}
        {items.map((i) => (
          <RadixToast.Root key={i.id} onOpenChange={(o) => { if (!o) setItems((x) => x.filter((y) => y.id !== i.id)); }} className="toast-root flex items-center gap-3 rounded-(--radius-base) border border-line bg-surface-2 px-4 py-3 text-ink shadow-sheet">
            <Icon name={icon[i.tone]} className={i.tone === 'success' ? 'text-success' : 'text-danger'} />
            <RadixToast.Description className="m-0 min-w-0 flex-1">{i.text}</RadixToast.Description>
          </RadixToast.Root>
        ))}
        <RadixToast.Viewport className="pb-safe fixed inset-x-0 bottom-24 z-[60] mx-auto flex w-full max-w-md list-none flex-col gap-2 px-5 outline-none" />
      </RadixToast.Provider>
    </Ctx.Provider>
  );
}
