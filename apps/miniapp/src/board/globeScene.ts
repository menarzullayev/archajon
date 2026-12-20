// The night globe (owner decision 38): a dark three.js globe opening on Uzbekistan. The land is a dot matrix cut from a 1-degree mask, the edge glows
// like the app's aurora, and every region is a warm gold point that is brighter and bigger with more trees. A tap on a point picks that region; the
// viewer's own region carries a pulsing ring and a "You are here" chip. Loaded lazily by BoardGlobe.tsx only when WebGL works and the person has not
// asked for less motion; everyone else gets the ranked list.
import * as THREE from 'three';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { radialTexture } from '../tree/sceneKit.ts';
import { decodeMask, landPoints } from './land.ts';
import { chooseSide, labelRect, type Pt, type Rect } from './labelLayout.ts';
import { LAND_MASK_B64 } from './landmask.ts';
import { LABEL_SIDE, PLACE_CITY, UZ_CENTRE, dotLevel, facing, frontAngles, latLonToVector, topByTrees, type Side, type Vec3 } from './places.ts';
import type { Region } from '../regions.ts';

export interface GlobePlace { region: Region; trees: number; score: number }
export interface GlobeOptions {
  places: readonly GlobePlace[];
  /** The viewer's region: a gold ring and the chip `youLabel`. */
  you: Region | null;
  youLabel: string;
  /** The display name of a region (for the labels of the top cities). */
  name: (region: Region) => string;
  /** Cheaper settings for weak phones and software WebGL. */
  low: boolean;
  /** prefers-reduced-motion: no intro, drift, inertia or pulse; the globe is drawn once and on each change. */
  reduced: boolean;
  onPick: (region: Region) => void;
}
export interface GlobeScene {
  /** Marks a region (or none) and turns the globe to it. */
  select(region: Region | null): void;
  dispose(): void;
}

const GOLD = '#ffb637';
const GOLD_HOT = '#ffe3a0';
const FOV = 36;
/** Camera distance from the centre: Uzbekistan fills the width at START, the whole globe is in view at MAX. */
const START_DIST = 2.25;
const INTRO_DIST = 3.3;
const MIN_DIST = 1.2;
const MAX_DIST = 3.6;
/** The names of this many cities (the ones with the most trees) are written on the globe. */
const LABELLED = 5;
/** Taps closer than this (px) to a dot pick it; a longer pointer move is a drag. */
const TAP_PX = 8;
const HIT_PX = 30;

const LAND_VERT = /* glsl */ `
  attribute vec3 aColor;
  attribute float aSize;
  uniform float uK;
  uniform float uComp;
  varying vec3 vColor;
  varying float vFade;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec3 n = normalize(normalMatrix * normalize(position));
    float f = dot(n, normalize(-mv.xyz));
    vColor = aColor;
    vFade = smoothstep(0.02, 0.4, f);
    gl_PointSize = f < -0.05 ? 0.0 : aSize * uK * uComp / -mv.z;
    gl_Position = projectionMatrix * mv;
  }`;
const LAND_FRAG = /* glsl */ `
  varying vec3 vColor;
  varying float vFade;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float core = 1.0 - smoothstep(0.38, 0.7, d);
    float halo = (1.0 - smoothstep(0.0, 1.0, d)) * 0.32;
    float a = max(core, halo) * vFade;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor, a);
  }`;
const SEA_VERT = /* glsl */ `
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }`;
const SEA_FRAG = /* glsl */ `
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    float nv = clamp(dot(vN, vV), 0.0, 1.0);
    float l = clamp(dot(vN, normalize(vec3(-0.6, 0.7, 0.35))) * 0.5 + 0.5, 0.0, 1.0);
    vec3 col = mix(vec3(0.010, 0.026, 0.066), vec3(0.040, 0.135, 0.250), pow(l, 1.6));
    col += vec3(0.05, 0.42, 0.52) * pow(1.0 - nv, 3.0) * 0.42;
    gl_FragColor = vec4(col, 1.0);
  }`;
const AIR_FRAG = /* glsl */ `
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    float t = clamp(-dot(vN, vV), 0.0, 1.0);
    float g = pow(smoothstep(0.0, 0.5, t), 1.7);
    gl_FragColor = vec4(vec3(0.16, 0.78, 0.86), g * 0.85);
  }`;

/** A small deterministic random source: the same stars and the same dot sizes on every run. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The dot matrix of the continents as one Points object (one draw call): cool teal, a little brighter around Central Asia. */
function buildLand(k: { value: number }, comp: { value: number }): THREE.Points {
  const ll = landPoints(decodeMask(LAND_MASK_B64));
  const n = ll.length / 2;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const size = new Float32Array(n);
  const rand = rng(7);
  const centre = new THREE.Vector3(...latLonToVector(UZ_CENTRE.lat, UZ_CENTRE.lon));
  const p = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const [x, y, z] = latLonToVector(ll[i * 2]!, ll[i * 2 + 1]!);
    pos.set([x * 1.003, y * 1.003, z * 1.003], i * 3);
    // brighter near Central Asia: a soft bell over the angle from the Uzbekistan centre
    const ang = Math.acos(Math.min(1, p.set(x, y, z).dot(centre)));
    const near = Math.exp(-((ang / 0.3) ** 2));
    const v = 0.82 + 0.3 * rand();
    col.set([(0.22 + 0.3 * near) * v, (0.52 + 0.4 * near) * v, (0.7 + 0.28 * near) * v], i * 3);
    size[i] = 0.0104 * (0.85 + 0.3 * rand());
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  const m = new THREE.ShaderMaterial({ vertexShader: LAND_VERT, fragmentShader: LAND_FRAG, uniforms: { uK: k, uComp: comp }, transparent: true, depthWrite: false });
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  return pts;
}

/** A faint static star field far behind the globe. */
function buildStars(texture: THREE.Texture, count: number): THREE.Points {
  const rand = rng(21);
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const u = rand() * 2 - 1;
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(1 - u * u);
    pos.set([Math.cos(a) * r * 30, u * 30, Math.sin(a) * r * 30], i * 3);
    const b = 0.18 + 0.5 * rand() ** 3;
    col.set([b * 0.8, b * 0.92, b], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = new THREE.PointsMaterial({ size: 2.4, sizeAttenuation: false, map: texture, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  return new THREE.Points(g, m);
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** The shortest signed turn from `from` to `to`, in radians. */
const turn = (from: number, to: number) => ((((to - from) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;

/** The gap (px) between a city's dot and its name, and the radius (px) other names keep clear of a dot. */
const LABEL_GAP = 13;
const DOT_CLEAR = 5;
/** The chip's distance above or below its dot, the end of its leader line, and the chip's own box size is measured. */
const CHIP_GAP = 36;
/** The offset of a city's name from its dot, by side. */
const SIDE_STYLE: Record<Side, Partial<CSSStyleDeclaration>> = {
  n: { left: '0', bottom: `${LABEL_GAP}px`, transform: 'translateX(-50%)' },
  s: { left: '0', top: `${LABEL_GAP}px`, transform: 'translateX(-50%)' },
  e: { left: `${LABEL_GAP}px`, top: '0', transform: 'translateY(-50%)' },
  w: { right: `${LABEL_GAP}px`, top: '0', transform: 'translateY(-50%)' },
};
const setSide = (el: HTMLElement, side: Side) => {
  Object.assign(el.style, { left: '', right: '', top: '', bottom: '', transform: '' }, SIDE_STYLE[side]);
};
const OPPOSITE: Record<Side, Side[]> = { n: ['s', 'e', 'w'], s: ['n', 'e', 'w'], e: ['w', 'n', 's'], w: ['e', 'n', 's'] };

/** The scene in `host` (which must be positioned); it draws until `dispose`. */
export function createGlobeScene(host: HTMLElement, o: GlobeOptions): GlobeScene {
  const size = () => ({ w: Math.max(1, host.clientWidth), h: Math.max(1, host.clientHeight) });
  const { w, h } = size();
  const pixelRatio = Math.min(window.devicePixelRatio || 1, o.low ? 1.25 : 2);
  const renderer = new THREE.WebGLRenderer({ antialias: !o.low, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(w, h);
  renderer.setClearColor(0x000000, 0);
  const labels = new CSS2DRenderer();
  labels.setSize(w, h);
  // left-to-right whatever the page's direction: the renderer places each label by a translate from the container's left edge (in Arabic the page is right-to-left)
  Object.assign(labels.domElement.style, { position: 'absolute', inset: '0', pointerEvents: 'none', overflow: 'hidden', direction: 'ltr' });
  host.append(renderer.domElement, labels.domElement);
  const el = renderer.domElement;
  el.style.touchAction = 'none';
  el.style.display = 'block';

  const animated = !o.reduced;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, w / h, 0.05, 80);
  /** CSS pixels per world unit at distance 1 (the pixel size of a thing at the camera's focus); the points shader wants device pixels. */
  const kCss = () => size().h / (2 * Math.tan((FOV * Math.PI) / 360));
  const uK = { value: kCss() * pixelRatio };
  const uComp = { value: 1 };

  // the globe turns about its own pole; the start angle brings Uzbekistan to the front
  const globe = new THREE.Group();
  const start = frontAngles(UZ_CENTRE);
  const rot = { x: start.x, y: start.y };
  globe.rotation.set(rot.x, rot.y, 0, 'XYZ');
  scene.add(globe);

  const glowTex = radialTexture(64, [[0, 1], [0.18, 0.75], [0.5, 0.22], [1, 0]]);
  const discTex = radialTexture(64, [[0, 1], [0.55, 1], [0.7, 0], [1, 0]]);
  const ringTex = radialTexture(128, [[0, 0], [0.66, 0], [0.8, 1], [0.92, 0], [1, 0]]);
  const starTex = radialTexture(32, [[0, 1], [0.35, 0.55], [1, 0]]);

  const sea = new THREE.Mesh(new THREE.SphereGeometry(1, o.low ? 48 : 96, o.low ? 24 : 48), new THREE.ShaderMaterial({ vertexShader: SEA_VERT, fragmentShader: SEA_FRAG }));
  const land = buildLand(uK, uComp);
  globe.add(sea, land);
  const air = new THREE.Mesh(new THREE.SphereGeometry(1.13, 64, 48), new THREE.ShaderMaterial({
    vertexShader: SEA_VERT, fragmentShader: AIR_FRAG, side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  scene.add(air, buildStars(starTex, o.low ? 220 : 480));

  // the cities: a hot core, an additive glow, and (for the top few) a name
  const max = Math.max(1, ...o.places.map((p) => p.trees));
  const topNames = new Set(topByTrees(o.places, LABELLED).map((p) => p.region));
  let selected: Region | null = null;
  const unit = new THREE.Vector3();
  const cities = o.places.map((p, i) => {
    const level = dotLevel(p.trees, max);
    const c = PLACE_CITY[p.region];
    const [x, y, z] = latLonToVector(c.lat, c.lon);
    const at = new THREE.Vector3(x, y, z);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: GOLD, opacity: 0.4 + 0.6 * level, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: discTex, color: level > 0.05 ? GOLD_HOT : GOLD, opacity: 0.55 + 0.45 * level, transparent: true, depthWrite: false }));
    glow.position.copy(at).multiplyScalar(1.006);
    core.position.copy(at).multiplyScalar(1.008);
    glow.renderOrder = 2;
    core.renderOrder = 3;
    globe.add(glow, core);
    const wrap = document.createElement('div');
    const text = document.createElement('span');
    text.textContent = o.name(p.region);
    text.className = 'font-heading';
    Object.assign(text.style, {
      position: 'absolute', whiteSpace: 'nowrap', fontSize: '11px', fontWeight: '700', letterSpacing: '0.02em', color: 'rgba(255,240,205,0.95)',
      textShadow: '0 0 6px rgba(2,6,18,0.95), 0 1px 2px rgba(0,0,0,0.9)', transition: 'opacity 0.25s',
    });
    setSide(text, LABEL_SIDE[p.region]);
    wrap.append(text);
    const label = new CSS2DObject(wrap);
    label.position.copy(at).multiplyScalar(1.01);
    globe.add(label);
    return {
      region: p.region, at, glow, core, text, label, level, phase: i * 1.7, glowBase: 0.03 + 0.05 * level, coreBase: 0.0082 + 0.0092 * level,
      side: LABEL_SIDE[p.region], sx: 0, sy: 0, f: 0, lw: 0, lh: 0,
    };
  });
  const byRegion = new Map(cities.map((c) => [c.region, c]));

  // the selected dot: a steady pale ring
  const selRing = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTex, color: GOLD_HOT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.95 }));
  selRing.visible = false;
  selRing.renderOrder = 4;
  globe.add(selRing);

  // the viewer's region: a ring that keeps expanding and a chip above the dot on a short line, clear of the dot itself
  const youCity = o.you ? byRegion.get(o.you) ?? null : null;
  let youRing: THREE.Sprite | null = null;
  let youWrap: HTMLElement | null = null;
  let youObj: CSS2DObject | null = null;
  let youLine: HTMLElement | null = null;
  let youChip: HTMLElement | null = null;
  let youSide: 'n' | 's' = 'n';
  /** The chip sits above its dot, or below when the neighbours are above; the line runs from the dot's edge to the chip. */
  const setYouSide = (side: 'n' | 's') => {
    youSide = side;
    if (!youChip || !youLine) return;
    const up = side === 'n';
    Object.assign(youChip.style, { top: up ? '' : `${CHIP_GAP}px`, bottom: up ? `${CHIP_GAP}px` : '' });
    Object.assign(youLine.style, {
      top: up ? '' : '10px', bottom: up ? '10px' : '',
      background: `linear-gradient(to ${up ? 'top' : 'bottom'}, ${GOLD}, rgba(255,182,55,0.15))`,
    });
  };
  if (youCity) {
    youRing = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTex, color: GOLD, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    youRing.position.copy(youCity.at).multiplyScalar(1.01);
    youRing.renderOrder = 4;
    globe.add(youRing);
    youWrap = document.createElement('div');
    youLine = document.createElement('span');
    Object.assign(youLine.style, { position: 'absolute', left: '0', width: '1px', height: `${CHIP_GAP - 12}px`, transform: 'translateX(-50%)' });
    youChip = document.createElement('span');
    youChip.className = 'glass-chip';
    youChip.textContent = o.youLabel;
    Object.assign(youChip.style, {
      position: 'absolute', left: '0', transform: 'translateX(-50%)', whiteSpace: 'nowrap', borderRadius: '999px', padding: '3px 10px',
      fontSize: '11px', fontWeight: '800', color: GOLD_HOT, boxShadow: '0 0 14px rgba(255,182,55,0.35)',
    });
    setYouSide('n');
    youWrap.style.transition = 'opacity 0.25s';
    youWrap.append(youLine, youChip);
    youObj = new CSS2DObject(youWrap);
    youObj.position.copy(youCity.at).multiplyScalar(1.01);
    globe.add(youObj);
  }

  // camera state: the distance eases to its target; the turn eases to `fly` after a pick and coasts with `vel` after a drag
  let dist = animated ? INTRO_DIST : START_DIST;
  let distT = START_DIST;
  let fly: { x: number; y: number } | null = null;
  const vel = { x: 0, y: 0 };
  const pointers = new Map<number, { x: number; y: number }>();
  let drag: { moved: number; at: number } | null = null;
  let pinch = 0;
  let born = performance.now();
  let last = born;

  /** Names and the chip claim their place in order of importance (the chip, the picked city, then the cities with the most trees); each takes the first side
   *  that is free of other names and dots, and keeps it until it no longer is, so the text does not jump about while the globe drifts. */
  const topList = topByTrees(o.places, LABELLED).map((p) => p.region);
  // sizes are read once (a layout read every frame would be wasted work); opacity is written only when it changes
  const sizes = new Map<HTMLElement, { w: number; h: number }>();
  const measure = (el: HTMLElement) => {
    let m = sizes.get(el);
    if (!m) {
      m = { w: el.offsetWidth, h: el.offsetHeight };
      if (m.w > 0) sizes.set(el, m);
    }
    return m;
  };
  const opacities = new WeakMap<HTMLElement, string>();
  const setOpacity = (el: HTMLElement, v: string) => {
    if (opacities.get(el) === v) return;
    opacities.set(el, v);
    el.style.opacity = v;
  };
  const layoutLabels = (cw: number, ch: number) => {
    const placed: Rect[] = [];
    // the picked city first, then the cities with the most trees
    const order = [...new Set<Region>([...(selected ? [selected] : []), ...topList])];
    const dotsOf = (skip: Region): Pt[] => cities.filter((d) => d.region !== skip && d.f > 0.05).map((d) => ({ x: d.sx, y: d.sy }));
    const show = new Set<Region>();
    let youShown = false;
    // the viewer's chip comes after the names, on the side that is free of names and dots; it must always show, so it gives up the dots, then the names
    const placeChip = () => {
      if (!youCity || !youChip || youCity.f <= 0.12) return;
      const m = measure(youChip);
      const c = youCity;
      if (m.w === 0) return;
      const rectOf = (s: Side) => labelRect(s, c.sx, c.sy, m.w, m.h, CHIP_GAP);
      const sides: Side[] = youSide === 'n' ? ['n', 's'] : ['s', 'n'];
      const pick = chooseSide(sides, rectOf, placed, dotsOf(c.region), cw, ch, DOT_CLEAR) ?? chooseSide(sides, rectOf, placed, [], cw, ch, 0)
        ?? chooseSide(sides, rectOf, [], [], cw, ch, 0) ?? youSide;
      if (pick !== youSide) setYouSide(pick as 'n' | 's');
      placed.push(rectOf(pick));
      placed.push(labelRect(pick, c.sx, c.sy, 3, CHIP_GAP - 10, 10));   // the leader line: no name may cross it
      youShown = true;
    };
    const placeName = (region: Region) => {
      const c = byRegion.get(region)!;
      if (c.f <= 0.12) return;
      const m = measure(c.text);
      if (m.w === 0) return;
      const rectOf = (s: Side) => labelRect(s, c.sx, c.sy, m.w, m.h, LABEL_GAP);
      const pref = LABEL_SIDE[region];
      const pick = chooseSide([...new Set<Side>([c.side, pref, ...OPPOSITE[pref]])], rectOf, placed, dotsOf(c.region), cw, ch, DOT_CLEAR);
      if (!pick) return;
      if (pick !== c.side) { c.side = pick; setSide(c.text, pick); }
      placed.push(rectOf(pick));
      show.add(region);
    };
    // the viewer's own city is named last: its chip and line come first so that its name goes where they are not
    for (const region of order) if (region !== youCity?.region) placeName(region);
    placeChip();
    if (youCity && order.includes(youCity.region)) placeName(youCity.region);
    for (const c of cities) {
      const fade = Math.round(clamp((c.f - 0.12) / 0.25, 0, 1) * 20) / 20;
      setOpacity(c.text, show.has(c.region) ? String(fade) : '0');
    }
    if (youWrap) setOpacity(youWrap, youShown && youCity ? String(Math.round(clamp((youCity.f - 0.12) / 0.25, 0, 1) * 20) / 20) : '0');
  };

  const apply = (now: number) => {
    const t = (now - born) / 1000;
    // the drift shrinks with the zoom so that it stays a few pixels, not a screenful, when the person is close in
    const sway = animated ? Math.min(1, (dist - 1) / (START_DIST - 1)) : 0;
    // a very slow drift to and fro about the point the person left the globe on
    globe.rotation.set(rot.x + sway * 0.01 * Math.sin(t * 0.17 + 1), rot.y + sway * 0.03 * Math.sin(t * 0.2), 0, 'XYZ');
    camera.position.set(0, 0, dist);
    uComp.value = (Math.max(dist - 1, 0.25) / (START_DIST - 1)) ** 0.5;
    const cityK = (Math.max(dist - 1, 0.25) / (START_DIST - 1)) ** 0.55;
    const campos: Vec3 = [0, 0, dist];
    camera.updateMatrixWorld();
    const { w: cw, h: ch } = size();
    for (const c of cities) {
      const pulse = animated ? Math.sin(t * 2 + c.phase) : 0;
      c.glow.scale.setScalar(c.glowBase * cityK * (1 + 0.14 * pulse));
      c.core.scale.setScalar(c.coreBase * cityK);
      unit.copy(c.at).applyQuaternion(globe.quaternion);
      c.f = facing([unit.x, unit.y, unit.z], campos);
      unit.multiplyScalar(1.008).project(camera);
      c.sx = ((unit.x + 1) / 2) * cw;
      c.sy = ((1 - unit.y) / 2) * ch;
    }
    layoutLabels(cw, ch);
    if (youRing) {
      const phase = animated ? (t % 2.2) / 2.2 : 0.3;
      youRing.scale.setScalar((0.034 + 0.085 * phase) * cityK);
      youRing.material.opacity = 1 - phase;
    }
    if (selected && selRing.visible) selRing.scale.setScalar(0.045 * cityK * (animated ? 1 + 0.05 * Math.sin(t * 3) : 1));
    renderer.render(scene, camera);
    labels.render(scene, camera);
  };

  const frame = (now: number) => {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    if (animated) {
      dist += (distT - dist) * (1 - Math.exp(-dt * (now - born < 2800 ? 2.2 : 8)));
      if (fly) {
        const k = 1 - Math.exp(-dt * 4.5);
        rot.y += turn(rot.y, fly.y) * k;
        rot.x += (fly.x - rot.x) * k;
      } else if (!drag) {
        rot.y += vel.y * dt;
        rot.x = clamp(rot.x + vel.x * dt, -1.25, 1.25);
        const damp = Math.exp(-dt * 3.2);
        vel.x *= damp;
        vel.y *= damp;
      }
    } else dist = distT;
    apply(now);
  };

  // draws while the tab is shown and the globe is on screen; reduced motion draws once and after each change
  let raf = 0;
  let pageShown = !document.hidden;
  let inView = true;
  const loop = (now: number) => { frame(now); raf = requestAnimationFrame(loop); };
  const sync = () => {
    const run = animated && pageShown && inView;
    if (run && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); }
    else if (!run && raf) { cancelAnimationFrame(raf); raf = 0; }
  };
  const redraw = () => { if (!animated) frame(performance.now()); };
  const onVisibility = () => { pageShown = !document.hidden; sync(); };
  document.addEventListener('visibilitychange', onVisibility);
  const io = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((es) => { inView = es.some((e) => e.isIntersecting); sync(); });
  io?.observe(host);
  born = performance.now();
  if (animated) sync(); else frame(born);

  // a tap picks the dot nearest to the pointer among those facing the viewer
  const v = new THREE.Vector3();
  const pickAt = (cx: number, cy: number): Region | null => {
    const r = el.getBoundingClientRect();
    let best: Region | null = null;
    let bestD = HIT_PX * HIT_PX;
    for (const c of cities) {
      c.core.getWorldPosition(v);
      if (facing([v.x, v.y, v.z], [camera.position.x, camera.position.y, camera.position.z]) < 0.08) continue;
      v.project(camera);
      const dd = (r.left + ((v.x + 1) / 2) * r.width - cx) ** 2 + (r.top + ((1 - v.y) / 2) * r.height - cy) ** 2;
      if (dd < bestD) { bestD = dd; best = c.region; }
    }
    return best;
  };
  /** Pixels on the screen per radian of turn at the middle of the globe, so a drag keeps the map under the finger. */
  const pxPerRad = () => kCss() / Math.max(0.2, dist - 1);
  const down = (e: PointerEvent) => {
    el.setPointerCapture?.(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    fly = null;
    if (pointers.size === 1) { drag = { moved: 0, at: performance.now() }; vel.x = 0; vel.y = 0; el.style.cursor = 'grabbing'; }
    else { if (drag) drag.moved = 999; const [a, b] = [...pointers.values()]; pinch = Math.hypot(a!.x - b!.x, a!.y - b!.y); }
  };
  const move = (e: PointerEvent) => {
    const p = pointers.get(e.pointerId);
    if (!p || !drag) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      if (pinch > 0 && d > 0) distT = clamp(distT * (pinch / d), MIN_DIST, MAX_DIST);
      pinch = d;
      redraw();
      return;
    }
    drag.moved += Math.abs(dx) + Math.abs(dy);
    const k = 1 / pxPerRad();
    rot.y += dx * k;
    rot.x = clamp(rot.x + dy * k, -1.25, 1.25);
    const now = performance.now();
    const dtS = Math.max(0.008, (now - drag.at) / 1000);
    drag.at = now;
    if (animated) { vel.y = vel.y * 0.5 + 0.5 * (dx * k) / dtS; vel.x = vel.x * 0.5 + 0.5 * (dy * k) / dtS; }
    redraw();
  };
  const up = (e: PointerEvent) => {
    if (!pointers.delete(e.pointerId)) return;
    const was = drag;
    if (pointers.size === 0) {
      drag = null;
      el.style.cursor = 'grab';
      if (was && performance.now() - was.at > 90) { vel.x = 0; vel.y = 0; }   // it stopped before the finger left: no coasting
      if (was && was.moved < TAP_PX && e.type === 'pointerup') {
        const region = pickAt(e.clientX, e.clientY);
        if (region) o.onPick(region);
      }
    } else pinch = 0;
  };
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    distT = clamp(distT * Math.exp(e.deltaY * 0.0012), MIN_DIST, MAX_DIST);
    redraw();
  };
  el.style.cursor = 'grab';
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', wheel, { passive: false });

  const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
    const s = size();
    renderer.setSize(s.w, s.h);
    labels.setSize(s.w, s.h);
    camera.aspect = s.w / s.h;
    camera.updateProjectionMatrix();
    uK.value = kCss() * pixelRatio;
    redraw();
  });
  ro?.observe(host);

  return {
    select(region) {
      selected = region;
      const c = region ? byRegion.get(region) : undefined;
      selRing.visible = !!c;
      if (c) {
        selRing.position.copy(c.at).multiplyScalar(1.012);
        const to = frontAngles(PLACE_CITY[c.region]);
        if (animated) fly = { x: to.x, y: to.y }; else { rot.x = to.x; rot.y = to.y; }
      }
      redraw();
    },
    dispose() {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      ro?.disconnect();
      io?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel);
      scene.traverse((obj) => {
        const m = obj as THREE.Mesh;
        m.geometry?.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose();
      });
      for (const c of cities) globe.remove(c.label);
      if (youObj) globe.remove(youObj);
      glowTex.dispose();
      discTex.dispose();
      ringTex.dispose();
      starTex.dispose();
      renderer.dispose();
      renderer.forceContextLoss();   // a phone keeps only a few WebGL contexts: give this one back at once
      el.remove();
      labels.domElement.remove();
    },
  };
}
