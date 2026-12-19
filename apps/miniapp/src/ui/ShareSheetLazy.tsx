import { lazy, Suspense, type ComponentProps } from 'react';

// The share sheet (QR, copy, share) opens on a tap: its own chunk keeps the entry under the budget (scripts/check-bundle.mjs).
const ShareSheetChunk = lazy(() => import('./ShareSheet.tsx').then((m) => ({ default: m.ShareSheet })));
export function ShareSheet(props: ComponentProps<typeof ShareSheetChunk>) {
  return <Suspense fallback={null}><ShareSheetChunk {...props} /></Suspense>;
}
