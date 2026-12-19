import { createContext, lazy, Suspense, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

export type ToastTone = 'success' | 'error';
export interface ToastItem { id: number; text: string; tone: ToastTone }
const Ctx = createContext<(text: string, tone?: ToastTone) => void>(() => undefined);
/** `const toast = useToast(); toast('Copied')`. One provider at the app root (Shell). */
export const useToast = () => useContext(Ctx);

const ToastViewChunk = lazy(() => import('./ToastView.tsx').then((m) => ({ default: m.ToastView })));

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const push = useCallback((text: string, tone: ToastTone = 'success') => setItems((x) => [...x.slice(-1), { id: Date.now() + Math.random(), text, tone }]), []);
  const dismiss = useCallback((id: number) => setItems((x) => x.filter((y) => y.id !== id)), []);
  const value = useMemo(() => push, [push]);
  return (
    <Ctx.Provider value={value}>
      {children}
      {items.length > 0 && <Suspense fallback={null}><ToastViewChunk items={items} onDismiss={dismiss} /></Suspense>}
    </Ctx.Provider>
  );
}
