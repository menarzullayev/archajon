import { lazy, Suspense } from 'react';
import { useI18n } from '../i18n/index.tsx';
import { store } from '../state/storage.ts';
import { TreeArt } from '../ui/art.tsx';
import type { Ornament } from './layout.ts';

const TreeScene = lazy(() => import('./TreeScene.tsx'));
export function webglAvailable(): boolean {
  try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; }
}
/** The Stitch design is a flat vector tree, so that is the default. The r3f scene stays in the codebase behind
 *  localStorage `archajon.tree3d = 1` (and WebGL) until the owner decides whether 3D has a place in the final look. */
export const use3d = (): boolean => store.get('archajon.tree3d') === '1' && webglAvailable();

export function Tree({ ornaments, newest, placeholders = false }: { ornaments: readonly Ornament[]; newest?: number | undefined; placeholders?: boolean }) {
  const { t } = useI18n();
  return (
    <div data-testid="tree" className="relative mx-auto h-72 w-full max-w-xs">
      {use3d()
        ? <Suspense fallback={<p className="pt-24 text-center text-muted">{t('uiTreeLoading')}</p>}><TreeScene ornaments={ornaments} /></Suspense>
        : <TreeArt slots={ornaments.map((o) => o.slot)} names={Object.fromEntries(ornaments.map((o) => [o.slot, o.displayName]))} newest={newest} placeholders={placeholders} className="mx-auto h-full" />}
    </div>
  );
}
