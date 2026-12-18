import { useEffect, useRef, useState, type RefObject } from 'react';
import { TreeArt } from '../ui/art.tsx';
import type { GlowScene } from './glowScene.ts';
import type { Ornament } from './layout.ts';

/** The glowing particle tree (the landing's tree, owner decision 2026-12-19) runs wherever it can and nobody asked for less:
 *  WebGL2, no reduced motion, no data saver or very slow connection. Everyone else keeps the flat vector tree. */
export function canRunGlow(): boolean {
  try {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
    const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (c?.saveData || c?.effectiveType === 'slow-2g' || c?.effectiveType === '2g') return false;
    return !!document.createElement('canvas').getContext('webgl2');
  } catch { return false; }
}

/** The 3D scene in `host`; it is created once, new labels hang as new baubles. Falls back through `onFail`. */
/** `wide`: the scene spills past its box (the glow fades out in the open, it is not cut at a card edge) and the tree fits the box (`frame`). */
function Glow({ labels, intro, skip, frame, wide, onReady, onFail }: { labels: readonly string[]; intro: number; skip: boolean; frame?: RefObject<HTMLElement | null> | undefined; wide: boolean; onReady?: (() => void) | undefined; onFail: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<GlowScene | null>(null);
  const hung = useRef(0);
  const first = useRef({ labels, intro, frame, onReady, onFail });
  useEffect(() => {
    let dead = false;
    let s: GlowScene | null = null;
    const { labels: l, intro: i, frame: f, onReady: ready, onFail: fail } = first.current;
    import('./glowScene.ts').then((m) => {
      if (dead || !host.current) return;
      try { s = m.createGlowScene(host.current, [...l], { bg: '#000000', intro: i, frame: f?.current ?? null }); scene.current = s; hung.current = l.length; ready?.(); } catch { fail(); }
    }, fail);
    return () => { dead = true; s?.dispose(); scene.current = null; };
  }, []);
  const key = labels.join('\u0000');
  useEffect(() => {
    while (scene.current && hung.current < labels.length) scene.current.addOrnament(labels[hung.current++]!);
  }, [key]); // `labels` is a new array on every render: its contents are the key
  useEffect(() => { if (skip) scene.current?.skipIntro(); }, [skip]);
  return <div ref={host} aria-hidden className={`glow-host absolute ${wide ? 'glow-wide' : 'inset-0'}`} />;
}

/** The tree. `fill`: the tree is the whole background of its (positioned) parent, as on the first screen; otherwise a 288 px block.
 *  `labels` overrides the bauble names (default: the friends' names); `intro` is the build-up animation in seconds, `skip` ends it at once;
 *  `frame`: the band the tree must fit when the scene is larger than it (the first screen draws the scene behind its texts);
 *  `onReady`: the tree is on screen (the 3D scene started, or the flat tree is shown), so timed texts can start with it. */
export function Tree({ ornaments, newest, placeholders = false, fill = false, labels, intro = 0, skip = false, frame, onReady }: { ornaments: readonly Ornament[]; newest?: number | undefined; placeholders?: boolean; fill?: boolean; labels?: readonly string[]; intro?: number; skip?: boolean; frame?: RefObject<HTMLElement | null> | undefined; onReady?: () => void }) {
  const [glow, setGlow] = useState(canRunGlow);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!glow) onReady?.(); }, [glow]); // the flat tree is there at once
  const names = labels ?? ornaments.map((o) => o.displayName);
  return (
    <div ref={box} data-testid="tree" data-glow={glow ? '1' : '0'} className={fill ? 'absolute inset-0' : 'glow-card relative mx-auto h-72 w-full max-w-xs'}>
      {glow
        ? <Glow labels={names} intro={intro} skip={skip} frame={frame ?? (fill ? undefined : box)} wide={!fill} onReady={onReady} onFail={() => setGlow(false)} />
        : <TreeArt slots={ornaments.map((o) => o.slot)} names={Object.fromEntries(ornaments.map((o) => [o.slot, o.displayName]))} newest={newest} placeholders={placeholders} className={fill ? 'mx-auto h-full max-h-[60vh] pt-24' : 'mx-auto h-full'} />}
    </div>
  );
}
