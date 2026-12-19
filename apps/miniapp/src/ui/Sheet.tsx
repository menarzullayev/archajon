import { lazy, Suspense, useEffect, useState, type ComponentProps } from 'react';

// Radix Dialog (portal, focus trap, animations) loads only when a sheet first opens: it is not needed for the first screen.
const SheetChunk = lazy(() => import('./SheetImpl.tsx').then((m) => ({ default: m.Sheet })));
export function Sheet(props: ComponentProps<typeof SheetChunk>) {
  const [seen, setSeen] = useState(props.open);
  useEffect(() => { if (props.open) setSeen(true); }, [props.open]);
  if (!seen) return null;
  return <Suspense fallback={null}><SheetChunk {...props} /></Suspense>;
}
