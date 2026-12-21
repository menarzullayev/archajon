import { useEffect, useRef, useState, type RefObject } from 'react';
import { TreeArt } from '../ui/art.tsx';
import { sfx } from '../audio/sfx.ts';
import { useI18n } from '../i18n/index.tsx';
import { useLook } from '../look/look.tsx';
import { useDaylight } from '../ui/scheme.ts';
import type { GlowScene } from './glowScene.ts';
import type { SkyStyle, StarStyle } from './sky.ts';
import type { CelebrateTier, Friend } from './tiers.ts';
import { treeLife } from '../flows/levels.ts';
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

/** The 3D scene in `host`; it is created once, then follows `friends` (newcomers fly in). Falls back through `onFail`. */
/** `wide`: the scene spills past its box (the glow fades out in the open, it is not cut at a card edge) and the tree fits the box (`frame`). */
function Glow({ friends, growth, ribbon, places, celebrate, onPlace, intro, skip, frame, wide, sky, day = false, onReady, onFail }: { day?: boolean; friends: readonly Friend[]; growth?: number | undefined; ribbon?: string | undefined; places: boolean; celebrate?: CelebrateTier | null | undefined; onPlace?: (() => void) | undefined; intro: number; skip: boolean; frame?: RefObject<HTMLElement | null> | undefined; wide: boolean; sky: { star: StarStyle; sky: SkyStyle }; onReady?: (() => void) | undefined; onFail: () => void }) {
  const { t } = useI18n();
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<GlowScene | null>(null);
  const tap = useRef(onPlace); tap.current = onPlace;
  const ribbonNow = useRef(ribbon); ribbonNow.current = ribbon;
  const growthNow = useRef(growth); growthNow.current = growth;
  const placeLabel = t('uiPlaceEmpty');
  const placeLabelNow = useRef(placeLabel); placeLabelNow.current = placeLabel;
  const skyNow = useRef(sky); skyNow.current = sky;
  const celebrateNow = useRef(celebrate); celebrateNow.current = celebrate;
  const celebrated = useRef<CelebrateTier | null>(null);
  const first = useRef({ friends, places, intro, frame, day, onReady, onFail });
  useEffect(() => {
    let dead = false;
    let s: GlowScene | null = null;
    const { friends: f, places: p, intro: i, frame: fr, day: dy, onReady: ready, onFail: fail } = first.current;
    import('./glowScene.ts').then((m) => {
      if (dead || !host.current) return;
      try {
        s = m.createGlowScene(host.current, f, { bg: '#000000', day: dy, intro: i, frame: fr?.current ?? null, ...(ribbonNow.current ? { ribbon: ribbonNow.current } : {}), places: p, placeLabel: placeLabelNow.current, sky: skyNow.current, ...(tap.current ? { onPlace: () => { sfx.tap(); tap.current?.(); } } : {}), /* without it the "?" are signs, not buttons: no focus, no tap */ onLand: () => { sfx.chime(); sfx.sparkle(); } });
        scene.current = s; s.setGrowth(growthNow.current); if (celebrateNow.current != null) { celebrated.current = celebrateNow.current; s.celebrate(celebrateNow.current); } ready?.();
      } catch { fail(); }
    }, fail);
    return () => { dead = true; s?.dispose(); scene.current = null; };
  }, []);
  const key = friends.map((f) => `${f.key}:${f.label}:${f.score}:${f.photo ?? ''}:${f.hidden ? 'h' : ''}:${f.glyph ?? ''}:${f.quiet ? 'q' : ''}`).join('\u0000');
  useEffect(() => { scene.current?.setFriends(friends); }, [key]); // `friends` is a new array on every render: its contents are the key
  useEffect(() => { if (skip) scene.current?.skipIntro(); }, [skip]);
  useEffect(() => { scene.current?.setRibbon(ribbon); }, [ribbon]);
  useEffect(() => { scene.current?.setGrowth(growth); }, [growth]);
  useEffect(() => { scene.current?.setPlaceLabel(placeLabel); }, [placeLabel]);
  useEffect(() => {
    if (celebrate == null) { celebrated.current = null; return; }
    if (!scene.current || celebrated.current === celebrate) return;
    celebrated.current = celebrate;
    scene.current.celebrate(celebrate);
  }, [celebrate]);
  return <div ref={host} aria-hidden={!onPlace} className={`glow-host absolute ${wide ? 'glow-wide' : 'inset-0'}`} />;
}

/** The tree. `fill`: the tree is the whole background of its (positioned) parent, as on the first screen; otherwise a 288 px block.
 *  `owner`: the name on the gold ribbon under the star ("You (name)", decision 11); `ribbon`: the ribbon's text instead (a friend's view of the owner's tree: just the owner's name); `places`: the empty glass "?" places (decisions 12-14),
 *  a tap on one calls `onPlace`; `intro` is the build-up animation in seconds, `skip` ends it at once;
 *  `frame`: the band the tree must fit when the scene is larger than it (the first screen draws the scene behind its texts);
 *  `growth`: how many friends have guessed it: the tree is pale and slim at first and comes alive with them (idea 7); without it the tree is in full colour;
 *  `onReady`: the tree is on screen (the 3D scene started, or the flat tree is shown), so timed texts can start with it. */
export function Tree({ ornaments, growth, newest, placeholders = false, fill = false, owner, ribbon: ribbonText, places = true, celebrate, onPlace, intro = 0, skip = false, frame, sky, onReady }: { ornaments: readonly Ornament[]; growth?: number | undefined; newest?: number | undefined; placeholders?: boolean; fill?: boolean; owner?: string | null | undefined; ribbon?: string | undefined; places?: boolean; celebrate?: CelebrateTier | null | undefined; onPlace?: (() => void) | undefined; intro?: number; skip?: boolean; frame?: RefObject<HTMLElement | null> | undefined; sky?: { star?: string; sky?: string } | undefined; onReady?: () => void }) {
  const { t } = useI18n();
  const { look } = useLook();
  const [glow, setGlow] = useState(canRunGlow);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!glow) onReady?.(); }, [glow]); // the flat tree is there at once
  const friends = ornaments.map((o) => ({ key: String(o.slot), label: o.displayName, score: o.score, photo: o.photo ?? null, hidden: o.hidden === true, glyph: o.glyph, spot: o.spot, quiet: o.quiet }));
  const ribbon = ribbonText ?? (owner ? t('uiTreeYou', { name: owner }) : undefined);
  // the look's star and sky styles (workshop try-on passes them explicitly; every other tree follows the saved look)
  const skyOpts = { star: (sky?.star ?? look.star) as StarStyle, sky: (sky?.sky ?? look.sky) as SkyStyle };
  const daylight = useDaylight();   // idea 46: the scene is drawn again when day turns to night
  const skyKey = `${skyOpts.sky}:${skyOpts.star}:${daylight}`;
  return (
    <div ref={box} data-testid="tree" data-glow={glow ? '1' : '0'} data-sky={skyOpts.sky} data-star={skyOpts.star} data-daylight={daylight} className={fill ? 'absolute inset-0' : 'glow-card relative mx-auto h-72 w-full max-w-xs'}>
      {glow
        ? <Glow key={skyKey} friends={friends} growth={growth} ribbon={ribbon} places={places} celebrate={celebrate} onPlace={onPlace} intro={intro} skip={skip} frame={frame ?? (fill ? undefined : box)} wide={!fill} sky={skyOpts} day={daylight === 'day'} onReady={onReady} onFail={() => setGlow(false)} />
        : <>
          <TreeArt slots={ornaments.map((o) => o.slot)} names={Object.fromEntries(ornaments.map((o) => [o.slot, o.displayName]))} glyphs={Object.fromEntries(ornaments.flatMap((o) => (o.glyph ? [[o.slot, o.glyph]] : [])))} spots={Object.fromEntries(ornaments.flatMap((o) => (o.spot ? [[o.slot, o.spot]] : [])))} newest={newest} placeholders={placeholders} {...(growth === undefined ? {} : { life: treeLife(growth) })} className={fill ? 'mx-auto h-full max-h-[60vh] pt-2' : 'mx-auto h-full'} />
          {ribbon && <div data-testid="tree-ribbon" className={`orn-ribbon absolute left-1/2 -translate-x-1/2 ${fill ? 'top-[calc(0.5rem+0.15*min(100%,60vh))]' : 'top-11'}`}><span>{ribbon}</span></div>}
        </>}
    </div>
  );
}
