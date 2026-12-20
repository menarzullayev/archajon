import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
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

/** The globe's stage: about 58% of the screen, full width, melting into the page at its top and bottom edge. */
const STAGE: CSSProperties = {
  height: 'clamp(340px, 58svh, 620px)',
  maskImage: 'linear-gradient(to bottom, transparent 0, #000 7%, #000 84%, transparent 100%)',
  WebkitMaskImage: 'linear-gradient(to bottom, transparent 0, #000 7%, #000 84%, transparent 100%)',
};
/** Dark navy behind the canvas while three.js loads, and a soft vignette over it so the globe sinks into the night. */
const NIGHT = 'radial-gradient(ellipse at 50% 45%, #0a2342 0%, #050d1f 70%)';
const VIGNETTE = 'inset 0 0 80px 8px rgba(2, 6, 18, 0.72)';

/** The regions as buttons, most trees first, each with a bar scaled to the largest: the screen under the globe, and the whole tab for people without WebGL or with reduced motion. */
export function RegionList({ places, you, picked, onPick }: { places: readonly GlobePlace[]; you: Region | null; picked: Region | null; onPick: (r: Region) => void }) {
  const { t } = useI18n();
  const sorted = [...places].sort((a, b) => b.trees - a.trees || a.region.localeCompare(b.region));
  const max = Math.max(1, ...places.map((p) => p.trees));
  return (
    <ol data-testid="globe-list" data-name="globe.list" className="m-0 flex flex-col gap-2 p-0">
      {sorted.map((p, i) => (
        <li key={p.region} className="page-in list-none" style={{ animationDelay: `${Math.min(i, 6) * 50}ms` }}>
          <button type="button" data-name="globe.row-button" aria-pressed={picked === p.region} onClick={() => onPick(p.region)}
            className={`press glass-panel flex min-h-row w-full items-center gap-3 p-3 text-start ${picked === p.region ? 'rank-me' : ''}`}>
            <span data-name="globe.row-rank" className={`w-7 shrink-0 text-center font-heading text-lg font-black ${i < 3 ? 'text-accent-text' : 'text-muted'}`}>{i + 1}</span>
            <span className="flex min-w-0 flex-1 flex-col gap-1.5">
              <span className="flex min-w-0 items-center gap-2">
                <span data-name="globe.row-name" className="truncate font-semibold">{regionName(t, p.region)}</span>
                {you === p.region && <span data-name="globe.row-you-badge" className="glass-chip shrink-0 rounded-full px-2 py-0.5 text-xs font-bold text-accent-text">{t('uiYouAreHere')}</span>}
              </span>
              <span aria-hidden data-name="globe.row-bar" className="block overflow-hidden rounded-full" style={{ height: 6, background: 'color-mix(in srgb, currentColor 14%, transparent)' }}>
                <span className="block rounded-full" style={{ height: 6, width: `${Math.max(5, Math.round(100 * dotLevel(p.trees, max)))}%`, background: 'linear-gradient(90deg, var(--c-accent), #ffe3a0)' }} />
              </span>
            </span>
            <span data-name="globe.row-trees" className="shrink-0 text-sm font-semibold text-muted">{t('uiGlobeTrees', { n: p.trees })}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

/** The globe: built once its module has loaded (a separate chunk). If it cannot start, `onFail` switches the tab to the list. */
function Globe({ places, you, picked, onPick, onFail }: { places: readonly GlobePlace[]; you: Region | null; picked: Region | null; onPick: (r: Region) => void; onFail: () => void }) {
  const { t } = useI18n();
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<GlobeScene | null>(null);
  const pick = useRef(onPick);
  pick.current = onPick;
  const now = useRef(picked);
  now.current = picked;
  const youLabel = t('uiYouAreHere');
  useEffect(() => {
    let dead = false;
    const fail = () => { if (!dead) onFail(); };
    import('../board/globeScene.ts').then((m) => {
      if (dead || !host.current) return;
      try {
        scene.current = m.createGlobeScene(host.current, {
          places, you, youLabel, name: (r) => regionName(t, r), low: lowEnd(), reduced: false, onPick: (r) => pick.current(r),
        });
        scene.current.select(now.current);
      } catch { fail(); }
    }, fail);
    return () => { dead = true; scene.current?.dispose(); scene.current = null; };
  }, []); // built once per data set: the parent keys this component by it
  useEffect(() => { scene.current?.select(picked); }, [picked]);
  return (
    <div data-name="globe.stage" className="relative -mx-4" style={STAGE}>
      <div ref={host} aria-hidden="true" className="absolute inset-0 overflow-hidden" style={{ background: NIGHT }} />
      <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ boxShadow: VIGNETTE }} />
    </div>
  );
}

/** The bottom card of a picked dot: its region, its trees and score, and the button that opens the region's ranking. It stays above the tab bar while the list scrolls. */
function PlaceCard({ place, you, onShow }: { place: GlobePlace; you: Region | null; onShow: (r: Region) => void }) {
  const { t } = useI18n();
  return (
    <section aria-label={regionName(t, place.region)} data-testid="globe-card" data-name="globe.card" className="glass-panel glass-panel-strong sticky bottom-16 z-10 flex items-center gap-3 p-3 backdrop-blur-lg" style={{ backgroundColor: 'color-mix(in srgb, var(--c-bg) 94%, transparent)' }}>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h2 data-name="globe.card-name" className="m-0 truncate text-base font-black">{regionName(t, place.region)}</h2>
        <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
          <span data-name="globe.card-stats">{t('uiGlobeTrees', { n: place.trees })} · {place.score}</span>
          {you === place.region && <span data-name="globe.card-you-badge" className="glass-chip shrink-0 rounded-full px-2 py-0.5 text-xs font-bold text-accent-text">{t('uiYouAreHere')}</span>}
        </p>
      </div>
      <div className="max-w-[48%] shrink-0"><Button name="globe.show-button" variant="accent" onClick={() => onShow(place.region)}>{t('uiGlobeShow')}</Button></div>
    </section>
  );
}

/** The night globe tab of the leaderboard (owner decision 38): one dot per region, tap a dot (or a row) to pick its ranking. City level only. */
/** `emptyAction`: the button under the empty state (the page passes its own navigation). */
export function BoardGlobe({ onPick, emptyAction }: { onPick: (r: Region) => void; emptyAction?: ReactNode }) {
  const { t } = useI18n();
  const q = usePlaces(true);
  const [mode, setMode] = useState<'globe' | 'list'>(() => globeMode({ webgl: hasWebgl(), reduced: reducedMotion() }));
  const [picked, setPicked] = useState<Region | null>(null);
  if (q.error) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <Skeleton rows={3} />;
  const { places, me } = q.data;
  if (places.length === 0) return <EmptyState name="globe.empty" text={t('uiBoardNoResults')}>{emptyAction}</EmptyState>;
  const chosen = places.find((p) => p.region === picked) ?? null;
  return (
    <section data-testid="globe" data-name="globe.section" aria-label={t('uiGlobeLabel')} className="flex flex-col gap-3">
      {mode === 'globe' && (
        <>
          <Globe key={places.map((p) => `${p.region}:${p.trees}`).join(',')} places={places} you={me.region} picked={picked} onPick={setPicked} onFail={() => setMode('list')} />
          <p data-name="globe.hint" className="m-0 -mt-6 text-center text-sm text-muted">{t('uiGlobeHint')}</p>
        </>
      )}
      <RegionList places={places} you={me.region} picked={picked} onPick={setPicked} />
      {chosen && <PlaceCard place={chosen} you={me.region} onShow={onPick} />}
    </section>
  );
}
