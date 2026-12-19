import type { PlayHandle, PlayOpts } from './runtime.ts';

export type ConceptModule = { play(host: HTMLElement, opts: PlayOpts): PlayHandle };
export type { PlayHandle, PlayOpts };

// One dynamic import per concept so every concept is its own small lazy chunk (the entry bundle stays under budget).
const LOADERS: Record<number, () => Promise<ConceptModule>> = {
  1: () => import('./concepts/c01-breath.ts'),
  2: () => import('./concepts/c02-particles.ts'),
  3: () => import('./concepts/c03-garland.ts'),
  4: () => import('./concepts/c04-globe.ts'),
  5: () => import('./concepts/c05-aurora.ts'),
  6: () => import('./concepts/c06-star.ts'),
  7: () => import('./concepts/c07-word.ts'),
  8: () => import('./concepts/c08-gift.ts'),
  9: () => import('./concepts/c09-ring.ts'),
  10: () => import('./concepts/c10-orbits.ts'),
};

export function loadConcept(n: number): Promise<ConceptModule> {
  return (LOADERS[n] ?? LOADERS[1]!)();
}
