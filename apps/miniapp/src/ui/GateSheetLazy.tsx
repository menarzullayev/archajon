import { lazy, Suspense, useEffect, useState, type ComponentProps } from 'react';

// The terms-and-age sheet opens on a tap ("make my tree", the first answer): its radio group and check boxes stay out of the entry chunk.
const GateSheetChunk = lazy(() => import('./GateSheet.tsx').then((m) => ({ default: m.GateSheet })));
export function GateSheet(props: ComponentProps<typeof GateSheetChunk>) {
  const [seen, setSeen] = useState(props.open);
  useEffect(() => { if (props.open) setSeen(true); }, [props.open]);
  if (!seen) return null;
  return <Suspense fallback={null}><GateSheetChunk {...props} /></Suspense>;
}
