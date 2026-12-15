import { lazy, Suspense } from 'react';
import { useI18n } from '../i18n/index.tsx';
import { TreeMark } from '../ui/TreeMark.tsx';
import type { Ornament } from './layout.ts';

const TreeScene = lazy(() => import('./TreeScene.tsx'));

export function webglAvailable(): boolean {
  try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; }
}

export function Tree({ ornaments }: { ornaments: readonly Ornament[] }) {
  const { t } = useI18n();
  const fallback = <TreeMark baubles={ornaments.map((o) => o.displayName)} className="mx-auto h-full" />;
  return (
    <div data-testid="tree" className="h-72 w-full">
      {webglAvailable() ? <Suspense fallback={<p className="pt-24 text-center text-muted">{t('uiTreeLoading')}</p>}><TreeScene ornaments={ornaments} /></Suspense> : fallback}
    </div>
  );
}
