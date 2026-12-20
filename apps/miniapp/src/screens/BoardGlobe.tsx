import { useEffect, useRef, useState } from 'react';
import { usePlaces } from '../api/hooks.ts';
import { dotLevel } from '../board/places.ts';
import type { GlobePlace, GlobeScene } from '../board/globeScene.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Key } from '../i18n/translate.ts';
import { regionKey, type Region } from '../regions.ts';
import { Button } from '../ui/Button.tsx';
import { EmptyState, ErrorState, Skeleton } from '../ui/States.tsx';

/** The 3D globe needs WebGL and a person who has not asked for less motion (owner decision 38); everyone else gets the list. */
export function globeMode(o: { webgl: boolean; reduced: boolean }): 'globe' | 'list' {
  return o.webgl && !o.reduced ? 'globe' : 'list';
}
function hasWebgl(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { return false; }
}
function reducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}
/** Weak phones and software WebGL (SwiftShader, llvmpipe) get the cheap preset: fewer segments, a smaller pixel ratio. */
function lowEnd(): boolean {
  const nav = navigator as Navigator & { deviceMemory?: number };
  if ((nav.deviceMemory ?? 4) <= 2 || (navigator.hardwareConcurrency || 4) <= 4) return true;
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    if (!gl || !info) return false;
    return /swiftshader|llvmpipe|software/i.test(String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)));
  } catch { return true; }
}

const regionName = (t: (k: Key) => string, r: Region): string => {
  const k = regionKey(r);
  return k ? t(k) : r;
};

/** The regions as buttons, most trees first: the list for people without WebGL or with reduced motion, and the screen readers' list over the globe. */
export function RegionList({ places, you, onPick, hidden = false }: { places: readonly GlobePlace[]; you: Region | null; onPick: (r: Region) => void; hidden?: boolean }) {
  const { t } = useI18n();
  const sorted = [...places].sort((a, b) => b.trees - a.trees || a.region.localeCompare(b.region));
  const max = Math.max(1, ...places.map((p) => p.trees));
  return (
    <ol data-testid="globe-list" className={`m-0 flex flex-col gap-2 p-0 ${hidden ? 'sr-only' : ''}`}>
      {sorted.map((p) => (
        <li key={p.region} className="list-none">
          <button type="button" onClick={() => onPick(p.region)} className="press glass-panel flex min-h-row w-full items-center gap-3 p-3 text-start">
            <span aria-hidden className="size-3 shrink-0 rounded-full bg-accent" style={{ opacity: 0.3 + 0.7 * dotLevel(p.trees, max) }} />
            <span className="min-w-0 flex-1 truncate font-semibold">
              {regionName(t, p.region)}
              {you === p.region && <span className="ms-2 text-sm text-accent-text">{t('uiYouAreHere')}</span>}
            </span>
            <span className="shrink-0 text-sm text-muted">{t('uiGlobeTrees', { n: p.trees })}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

/** The globe: built once its module has loaded (a separate chunk). If it cannot start, `onFail` switches the tab to the list. */
function Globe({ places, you, onPick, onFail }: { places: readonly GlobePlace[]; you: Region | null; onPick: (r: Region) => void; onFail: () => void }) {
  const { t } = useI18n();
  const host = useRef<HTMLDivElement>(null);
  const pick = useRef(onPick);
  pick.current = onPick;
  const youLabel = t('uiYouAreHere');
  useEffect(() => {
    let dead = false;
    let scene: GlobeScene | null = null;
    const fail = () => { if (!dead) onFail(); };
    import('../board/globeScene.ts').then((m) => {
      if (dead || !host.current) return;
      try {
        scene = m.createGlobeScene(host.current, { places, you, youLabel, low: lowEnd(), reduced: false, onPick: (r) => pick.current(r) });
      } catch { fail(); }
    }, fail);
    return () => { dead = true; scene?.dispose(); };
  }, []); // built once per data set: the parent keys this component by it
  return <div ref={host} aria-hidden="true" className="relative h-72 w-full overflow-hidden rounded-(--radius-base)" />;
}

/** The bottom card of a picked dot: its region, its trees and the button that opens the region's ranking. */
function PlaceCard({ place, you, onShow }: { place: GlobePlace; you: Region | null; onShow: (r: Region) => void }) {
  const { t } = useI18n();
  return (
    <section aria-label={regionName(t, place.region)} data-testid="globe-card" className="glass-panel glass-panel-strong flex items-center gap-3 p-3">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h2 className="m-0 truncate text-base font-black">{regionName(t, place.region)}</h2>
        <p className="m-0 text-sm text-muted">
          {t('uiGlobeTrees', { n: place.trees })}{you === place.region ? ` · ${t('uiYouAreHere')}` : ''}
        </p>
      </div>
      <Button variant="accent" onClick={() => onShow(place.region)}>{t('uiGlobeShow')}</Button>
    </section>
  );
}

/** The night globe tab of the leaderboard (owner decision 38): one dot per region, tap a dot to pick its ranking. City level only. */
export function BoardGlobe({ onPick }: { onPick: (r: Region) => void }) {
  const { t } = useI18n();
  const q = usePlaces(true);
  const [mode, setMode] = useState<'globe' | 'list'>(() => globeMode({ webgl: hasWebgl(), reduced: reducedMotion() }));
  const [picked, setPicked] = useState<Region | null>(null);
  if (q.error) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <Skeleton rows={3} />;
  const { places, me } = q.data;
  if (places.length === 0) return <EmptyState text={t('uiBoardEmpty')} />;
  const chosen = places.find((p) => p.region === picked) ?? null;
  return (
    <section data-testid="globe" aria-label={t('uiGlobeLabel')} className="flex flex-col gap-3">
      {mode === 'globe' && <Globe key={places.map((p) => `${p.region}:${p.trees}`).join(',')} places={places} you={me.region} onPick={setPicked} onFail={() => setMode('list')} />}
      <p className="m-0 text-sm text-muted">{t('uiGlobeHint')}</p>
      <RegionList places={places} you={me.region} onPick={setPicked} hidden={mode === 'globe'} />
      {chosen && <PlaceCard place={chosen} you={me.region} onShow={onPick} />}
    </section>
  );
}
