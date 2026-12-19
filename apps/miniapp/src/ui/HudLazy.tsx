import { lazy, Suspense, type ComponentProps } from 'react';

// The home buttons and their sheets load as their own chunk (the main bundle budget, scripts/check-bundle.mjs): they arrive while the tree builds up.
const HomeHudChunk = lazy(() => import('./HomeHud.tsx').then((m) => ({ default: m.HomeHud })));
export function HomeHud(props: ComponentProps<typeof HomeHudChunk>) {
  return <Suspense fallback={null}><HomeHudChunk {...props} /></Suspense>;
}
