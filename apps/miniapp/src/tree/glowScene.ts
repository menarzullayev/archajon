// The glowing particle tree (owner decision 2026-12-19: the landing hero's tree is the Mini App tree). Same scene as apps/landing/src/glow-scene.ts,
// plus: a background colour option, and an intro in which the particles fly in and build the tree from the bottom up before the star lights.
// Loaded lazily by Tree.tsx only when WebGL2 works and the person has not asked for less motion.
import * as THREE from 'three';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { dressFor, hangingOrder, placesFor, type Friend } from './tiers.ts';

const C = { bg: '#012727', teal: '#157670', tealGlow: '#2fc4b4', snow: '#dbf2f3', mint: '#b7e4e4', gold: '#fdbb41' } as const;
const col = (h: string): THREE.Color => new THREE.Color(h);
const H = 4.2;          // tree height
const R0 = 1.75;        // base radius
const TIERS = 3;
const rnd = (a: number, b: number): number => a + Math.random() * (b - a);

export interface Quality { low: boolean; reduced: boolean; pixelRatio: number }
/** Cheaper settings for weak phones (little memory or few cores). */
export function detectQuality(): Quality {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const low = (nav.deviceMemory ?? 4) <= 2 || (navigator.hardwareConcurrency || 4) <= 4;
  return { low, reduced: matchMedia('(prefers-reduced-motion: reduce)').matches, pixelRatio: Math.min(window.devicePixelRatio || 1, low ? 1.25 : 2) };
}
/** Calls `onSlow` once when the first `frames` frames average below `minFps`. */
export function fpsGuard(onSlow: () => void, frames = 90, minFps = 40): (now: number) => void {
  let n = 0; let t0 = 0; let done = false;
  return (now) => {
    if (done) return;
    if (n === 0) t0 = now;
    if (++n >= frames) { done = true; if ((frames * 1000) / (now - t0) < minFps) onSlow(); }
  };
}

function starShape(outer: number): THREE.Shape {
  const s = new THREE.Shape(); const inner = outer * 0.47;
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / 5; const r = i % 2 === 0 ? outer : inner;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r); else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  return s;
}
function crescentShape(R: number, r: number, d: number): THREE.Shape {
  const x = (d * d + R * R - r * r) / (2 * d); const y = Math.sqrt(Math.max(R * R - x * x, 0)); const t = Math.atan2(y, x);
  const s = new THREE.Shape();
  s.moveTo(x, y); s.absarc(0, 0, R, t, Math.PI * 2 - t, false); s.absarc(d, 0, r, Math.atan2(-y, x - d), Math.atan2(y, x - d), true); s.closePath();
  return s;
}
function sparkleShape(r: number): THREE.Shape {
  const k = r * 0.16; const s = new THREE.Shape();
  s.moveTo(0, r); s.quadraticCurveTo(k, k, r, 0); s.quadraticCurveTo(k, -k, 0, -r); s.quadraticCurveTo(-k, -k, -r, 0); s.quadraticCurveTo(-k, k, 0, r);
  return s;
}

/** Radius of the three-tier silhouette; f runs from 0 (base) to 1 (tip). */
function radiusAt(f: number): number {
  const t = f * TIERS; const u = t - Math.floor(t);
  return R0 * Math.pow(1 - f, 0.92) * (0.5 + 0.5 * Math.pow(1 - u, 0.75)) + 0.02;
}

const VERT = /* glsl */ `
  uniform float uTime; uniform float uSize; uniform float uPixel; uniform float uIntro;
  attribute float aScale; attribute float aPhase; attribute float aSpeed; attribute float aBirth; attribute vec3 aColor; attribute vec3 aFrom; attribute float aDelay;
  varying vec3 vColor; varying float vTw;
  float easeOutBack(float x){ float c1=1.70158; float c3=c1+1.0; float t=x-1.0; return 1.0 + c3*t*t*t + c1*t*t; }
  void main(){
    vColor = aColor;
    vTw = 0.62 + 0.38 * sin(uTime * aSpeed + aPhase);
    float born = clamp((uTime - aBirth) / 0.75, 0.0, 1.0);
    float grow = aBirth > 1e8 ? 0.0 : easeOutBack(born);
    float breathe = 1.0 + 0.18 * sin(uTime * 1.7 + aPhase * 6.2831);
    // intro: each particle flies from aFrom to its place, the lower ones first (aDelay), easing out
    float k = uIntro > 0.0 ? clamp((uTime - aDelay * uIntro) / (uIntro * 0.6), 0.0, 1.0) : 1.0;
    float e = 1.0 - pow(1.0 - k, 3.0);
    vec3 p = mix(aFrom, position, e);
    vTw *= mix(1.8, 1.0, e);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = aScale * uSize * uPixel * breathe * max(grow, 0.0) * (300.0 / -mv.z);
    gl_Position = projectionMatrix * mv;
  }`;
const FRAG = /* glsl */ `
  uniform float uOpacity; varying vec3 vColor; varying float vTw;
  void main(){
    float d = length(gl_PointCoord - 0.5);
    float core = 1.0 - smoothstep(0.0, 0.5, d); float glow = exp(-d * 6.0); float hot = 1.0 - smoothstep(0.0, 0.18, d);
    vec3 c = vColor * (core * 0.95 + glow * 0.5) * vTw + vec3(1.0, 0.97, 0.88) * hot * 0.22 * vTw;
    float a = (core * 0.75 + glow * 0.55) * uOpacity;
    if (a < 0.01) discard;
    gl_FragColor = vec4(c, a);
  }`;
const glowMaterial = (size: number, opacity: number, pixel: number): THREE.ShaderMaterial => new THREE.ShaderMaterial({
  uniforms: { uTime: { value: 0 }, uSize: { value: size }, uPixel: { value: pixel }, uOpacity: { value: opacity }, uIntro: { value: 0 } },
  vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
});

interface Dot { pos: [number, number, number]; color: THREE.Color; scale: number; speed?: number; birth?: number; from?: [number, number, number]; delay?: number }
function pointsGeometry(items: Dot[]): THREE.BufferGeometry {
  const n = items.length;
  const pos = new Float32Array(n * 3); const colr = new Float32Array(n * 3); const from = new Float32Array(n * 3);
  const scale = new Float32Array(n); const phase = new Float32Array(n); const speed = new Float32Array(n); const birth = new Float32Array(n); const delay = new Float32Array(n);
  items.forEach((p, i) => {
    pos.set(p.pos, i * 3); colr.set(p.color.toArray(), i * 3); from.set(p.from ?? p.pos, i * 3);
    scale[i] = p.scale; phase[i] = Math.random() * 6.2831; speed[i] = p.speed ?? rnd(1.2, 3.4); birth[i] = p.birth ?? 0; delay[i] = p.delay ?? 0;
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aColor', new THREE.BufferAttribute(colr, 3));
  g.setAttribute('aScale', new THREE.BufferAttribute(scale, 1)); g.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  g.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1)); g.setAttribute('aBirth', new THREE.BufferAttribute(birth, 1));
  g.setAttribute('aFrom', new THREE.BufferAttribute(from, 3)); g.setAttribute('aDelay', new THREE.BufferAttribute(delay, 1));
  return g;
}

/** Intro start of a tree particle: a wide swirl around and above the tree; it lands after `delay` (0..0.4 of the intro), lowest first. */
function flyIn(d: Dot): Dot {
  const [x, y, z] = d.pos; const a = Math.atan2(z, x) + rnd(1.2, 2.6); const r = rnd(3.5, 7);
  return { ...d, from: [Math.cos(a) * r, y + rnd(2, 6), Math.sin(a) * r], delay: Math.min(0.4, (y / (H + 0.6)) * 0.34 + rnd(0, 0.06)) };
}

/** The tip of the tree holds the same number of particles in a tiny space: shrink them there, or the additive glow burns into a white spike. */
const tip = (f: number): number => (f > 0.8 ? Math.max(0.4, 1 - (f - 0.8) * 3) : 1);

/** The tree's particles; the first `garland` of them are the three gold and snow garlands (they light up at 5 friends). */
function treeDots(count: number): { items: Dot[]; garland: number } {
  const items: Dot[] = [];
  const teal = col(C.teal); const glowT = col(C.tealGlow); const snow = col(C.snow); const gold = col(C.gold); const mint = col(C.mint);
  const spiral = Math.floor(count * 0.3);
  for (let i = 0; i < spiral; i++) {   // three garlands, gold and snow
    const k = i % 3; const f = Math.pow(Math.random(), 0.9) * 0.97;
    const a = f * Math.PI * 17 + (k * Math.PI * 2) / 3 + rnd(-0.05, 0.05); const r = radiusAt(f) * rnd(0.97, 1.08);
    items.push({ pos: [Math.cos(a) * r, f * H + 0.35, Math.sin(a) * r], color: Math.random() < 0.55 ? gold.clone() : snow.clone(), scale: rnd(0.9, 1.7) * tip(f) });
  }
  const body = Math.floor(count * 0.55);
  for (let i = 0; i < body; i++) {   // the teal body, snow on top of every tier
    const f = Math.pow(Math.random(), 0.85) * 0.98; const u = f * TIERS - Math.floor(f * TIERS);
    const a = Math.random() * Math.PI * 2; const r = radiusAt(f) * (0.3 + 0.7 * Math.pow(Math.random(), 0.45));
    const cap = u > 0.66 && Math.random() < 0.55;
    const c = cap ? snow.clone().lerp(mint, Math.random() * 0.35).multiplyScalar(0.8) : teal.clone().lerp(glowT, Math.random() * 0.6).multiplyScalar(1.7);
    items.push({ pos: [Math.cos(a) * r, f * H + 0.35, Math.sin(a) * r], color: c, scale: (cap ? rnd(0.7, 1.3) : rnd(0.55, 1.15)) * tip(f) });
  }
  const mound = count - spiral - body;
  for (let i = 0; i < mound; i++) {   // the snow drift
    const a = Math.random() * Math.PI * 2; const wave = 1 + 0.12 * Math.sin(a * 3) + 0.08 * Math.sin(a * 5 + 1); const r = 2.5 * wave * Math.sqrt(Math.random());
    items.push({ pos: [Math.cos(a) * r, 0.05 + Math.random() * 0.12 - r * 0.02, Math.sin(a) * r], color: mint.clone().multiplyScalar(0.85), scale: rnd(0.6, 1.15) });
  }
  for (let i = 0; i < 90; i++) {   // the trunk
    const a = Math.random() * Math.PI * 2; const r = 0.14 * Math.sqrt(Math.random());
    items.push({ pos: [Math.cos(a) * r, rnd(0.05, 0.6), Math.sin(a) * r], color: gold.clone().multiplyScalar(0.9), scale: rnd(0.6, 1.0) });
  }
  return { items, garland: spiral };
}

/** `n` places spread over the tree (golden-angle spiral), highest first: place 0 is for the best guesser.
 *  They stop below the owner's ribbon, so a name tag never covers it. */
export function ornamentSlots(n: number): THREE.Vector3[] {
  // even steps down the tree; each next place turns by the golden angle, so neighbours sit on different sides
  // and place 0 (the best guesser) starts in front of the camera
  return Array.from({ length: n }, (_, k) => {
    // 30-74% of the height: the tree's foot sits under the panel on the first screen (v3), and the top tag stays clear of the ribbon
    const f = 0.74 - ((k + 0.5) / n) * 0.44; const a = Math.PI / 2 - 0.3 + k * 2.399963; const r = radiusAt(f) * 1.02 + 0.05;
    return new THREE.Vector3(Math.cos(a) * r, f * H + 0.35, Math.sin(a) * r);
  });
}

function radialTexture(size: number, stops: [number, number][], srgb = false): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d')!; const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  stops.forEach(([o, a]) => g.addColorStop(o, `rgba(255,255,255,${a})`));
  x.fillStyle = g; x.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export interface GlowScene {
  /** The friends on the tree (any order): newcomers fly in from below, the rest move to their place by score. */
  setFriends(friends: readonly Friend[]): void;
  /** Stars lit on the tree while it is being made: one per answered question (owner decision 28). */
  setStars(n: number): void;
  /** The gold ribbon under the star; none when empty. */
  setRibbon(text: string | undefined): void;
  /** The accessible name of every empty "?" place. */
  setPlaceLabel(label: string): void;
  skipIntro(): void;
  dispose(): void;
}
export interface GlowOptions {
  /** The gold ribbon under the star (owner decision 11), e.g. "Sen (Aziz)"; none when empty. */
  ribbon?: string;
  /** Show the empty glass "?" places (owner decisions 12-14). */
  places?: boolean;
  /** Accessible name of an empty place; a tap on one calls `onPlace`. */
  placeLabel?: string;
  onPlace?: () => void;
  /** A friend who arrived while the tree was open has landed in their place (the sound effect, owner decision 19). */
  onLand?: () => void;
  /** Clear colour. Black with CSS `mix-blend-mode: screen` lets a CSS sky show through (the glow is additive). */
  bg?: string;
  /** Intro length in seconds (0 = the tree is there at once). The first baubles hang after it. */
  intro?: number;
  /** The tree is fitted into this element's band of the canvas (default: the whole canvas). */
  frame?: HTMLElement | null;
}

/** Draws the tree into `container` (it must have a size) with `friends` already hanging. Throws when WebGL cannot start: the caller keeps the flat tree. */
export function createGlowScene(container: HTMLElement, friends: readonly Friend[] = [], opts: GlowOptions = {}): GlowScene {
  const Q = detectQuality();
  const bg = opts.bg ?? C.bg;
  let intro = Q.reduced ? 0 : Math.max(0, opts.intro ?? 0);
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', alpha: false });
  renderer.setPixelRatio(Q.pixelRatio); renderer.setClearColor(bg, 1);
  renderer.domElement.className = 'glow-canvas';
  container.appendChild(renderer.domElement);
  const labels = new CSS2DRenderer(); labels.domElement.className = 'glow-labels';
  container.appendChild(labels.domElement);

  const scene = new THREE.Scene(); scene.background = col(bg);
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 80);
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), Q.low ? 0.6 : 0.8, 0.5, 0.55);
  composer.addPass(bloom); composer.addPass(new OutputPass());
  const group = new THREE.Group(); scene.add(group);

  const treeMat = glowMaterial(0.11, 0.95, Q.pixelRatio);
  const garlandMat = glowMaterial(0.11, 0.95, Q.pixelRatio);   // the garlands dim until 5 friends light them (decision 14)
  const { items: dots, garland } = treeDots(Q.low ? 3600 : 7500);
  const intoTree = (d: Dot[]): Dot[] => (intro > 0 ? d.map(flyIn) : d);
  group.add(new THREE.Points(pointsGeometry(intoTree(dots.slice(0, garland))), garlandMat));
  group.add(new THREE.Points(pointsGeometry(intoTree(dots.slice(garland))), treeMat));
  [treeMat, garlandMat].forEach((m) => { (m.uniforms.uIntro as { value: number }).value = intro; });

  const star = new THREE.Mesh(
    new THREE.ExtrudeGeometry(starShape(0.4), { depth: 0.12, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.035, bevelSegments: 2 }),
    new THREE.MeshBasicMaterial({ color: col(C.gold).multiplyScalar(0.95) }),
  );
  star.geometry.translate(0, 0, -0.06); star.position.set(0, H + 0.62, 0); scene.add(star);
  const burstMat = glowMaterial(0.07, 0.9, Q.pixelRatio);
  const burst = new THREE.Points(pointsGeometry(Array.from({ length: Q.low ? 90 : 180 }, () => {
    const d = new THREE.Vector3().randomDirection();
    return { pos: [d.x * 0.5, d.y * 0.5, d.z * 0.5] as [number, number, number], color: col(C.gold), scale: rnd(0.5, 1.1), speed: rnd(2, 5) };
  })), burstMat);
  burst.position.copy(star.position); scene.add(burst);

  const haloTex = radialTexture(256, [[0, 1], [0.18, 0.55], [0.4, 0.2], [0.7, 0.05], [1, 0]], true);
  const halo = (size: number, opacity: number): THREE.Sprite => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, color: C.gold, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending }));
    sp.scale.setScalar(size); scene.add(sp);
    return sp;
  };
  const starHalo = halo(2.6, 0.6);
  const moon = new THREE.Mesh(new THREE.ExtrudeGeometry(crescentShape(0.62, 0.52, 0.3), { depth: 0.14, bevelEnabled: false, curveSegments: 28 }), new THREE.MeshBasicMaterial({ color: col(C.gold).multiplyScalar(0.8) }));
  moon.rotation.z = Math.PI * 0.1; scene.add(moon);
  const moonHalo = halo(3.4, 0.45);
  const sparkleGeo = new THREE.ShapeGeometry(sparkleShape(0.2));
  const sparkleMat = new THREE.MeshBasicMaterial({ color: col(C.gold).multiplyScalar(1.1), side: THREE.DoubleSide });
  const sparkles = ([[-2.2, 4.3, 0.4, 1], [2.6, 2.4, 0.3, 0.8], [-2.6, 1.8, 0.3, 0.7]] as const).map(([x, y, z, s], i) => {
    const m = new THREE.Mesh(sparkleGeo, sparkleMat); m.position.set(x, y, z); m.userData = { base: s, phase: i * 1.7 }; scene.add(m);
    return m;
  });

  const snowN = Q.low ? 120 : 320; const BOX = { x: 10, y: 9, z: 8 };
  const snowPos = new Float32Array(snowN * 3); const snowSpeed = new Float32Array(snowN);
  for (let i = 0; i < snowN; i++) {
    snowPos[i * 3] = (Math.random() - 0.5) * BOX.x; snowPos[i * 3 + 1] = Math.random() * BOX.y; snowPos[i * 3 + 2] = (Math.random() - 0.5) * BOX.z; snowSpeed[i] = rnd(0.25, 0.7);
  }
  const snowGeo = new THREE.BufferGeometry(); snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
  scene.add(new THREE.Points(snowGeo, new THREE.PointsMaterial({ map: radialTexture(128, [[0, 1], [1, 0]]), size: 0.09, transparent: true, depthWrite: false, opacity: 0.8, blending: THREE.AdditiveBlending, color: 0xdbf2f3 })));

  // THREE.Clock is deprecated: a tiny clock with the same two reads
  const clock = { elapsedTime: 0, last: performance.now(), getDelta(): number { const n = performance.now(); const d = (n - this.last) / 1000; this.last = n; this.elapsedTime += d; return d; } };
  // the owner's ribbon (decision 11): under the star, facing the camera, not turning with the tree
  let ribbonEl: HTMLElement | null = null;
  let ribbonObj: CSS2DObject | null = null;
  const setRibbon = (text: string | undefined): void => {
    if (!text) {
      if (ribbonObj) scene.remove(ribbonObj);
      ribbonEl?.remove();
      ribbonObj = null; ribbonEl = null;
      return;
    }
    if (!ribbonEl) {
      ribbonEl = document.createElement('div'); ribbonEl.className = 'orn-ribbon'; ribbonEl.dataset.testid = 'tree-ribbon';
      ribbonEl.appendChild(document.createElement('span'));
      ribbonObj = new CSS2DObject(ribbonEl); ribbonObj.position.set(0, H + 0.62 - 0.56, 0.4); scene.add(ribbonObj);
    }
    ribbonEl.firstElementChild!.textContent = text;
  };
  setRibbon(opts.ribbon);

  // friends' baubles (decisions 12-17): gold glowing spheres with a name tag on places ordered by score; empty places are glass "?"
  const orbTex = radialTexture(128, [[0, 1], [0.2, 0.95], [0.45, 0.45], [0.75, 0.08], [1, 0]], true);
  const sparkTex = radialTexture(64, [[0, 1], [1, 0]], true);
  interface Hung { key: string; o: THREE.Object3D; orb: THREE.Sprite; el: HTMLElement; from: THREE.Vector3 | null; t0: number; landed: boolean; target: THREE.Vector3; phase: number }
  const hung = new Map<string, Hung>();
  const glass: { o: THREE.Object3D; el: HTMLButtonElement }[] = [];
  let placeLabel = opts.placeLabel;
  let places: THREE.Vector3[] = [];
  const sparks: { pts: THREE.Points; t0: number }[] = [];
  let dress = dressFor(0);
  const spawnSparks = (at: THREE.Vector3): void => {
    const n = Q.low ? 14 : 24; const g = new THREE.BufferGeometry(); const p = new Float32Array(n * 3); const v = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const d = new THREE.Vector3().randomDirection().multiplyScalar(rnd(0.6, 1.3)); p.set(at.toArray(), i * 3); v.set(d.toArray(), i * 3); }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.userData = { v, at: at.clone() };
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ map: sparkTex, color: C.gold, size: 0.09, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    group.add(pts); sparks.push({ pts, t0: clock.elapsedTime });
  };
  const layoutGlass = (from: number): void => {
    glass.forEach((g) => { group.remove(g.o); g.el.remove(); }); glass.length = 0;
    if (!opts.places) return;
    places.slice(from).forEach((pos, i) => {
      const el = document.createElement('button'); el.type = 'button'; el.className = 'orn-place'; el.textContent = '?';
      el.style.setProperty('--d', `${((i * 1.37) % 6).toFixed(2)}s`); el.style.setProperty('--k', `${(6 + ((i * 2.1) % 5)).toFixed(2)}s`);
      if (placeLabel) el.setAttribute('aria-label', placeLabel);
      if (opts.onPlace) el.addEventListener('click', () => opts.onPlace?.()); else el.classList.add('still');   // a friend's tree: only a sign
      const o = new THREE.Object3D(); o.position.copy(pos); o.add(new CSS2DObject(el)); group.add(o); glass.push({ o, el });
    });
  };
  const setPlaceLabel = (label: string): void => {
    placeLabel = label;
    glass.forEach((g) => { if (label) g.el.setAttribute('aria-label', label); else g.el.removeAttribute('aria-label'); });
  };
  const setFriends = (list: readonly Friend[], first = false): void => {
    const order = hangingOrder(list);
    const cap = placesFor(list.length);
    if (cap !== places.length) places = ornamentSlots(cap);
    dress = dressFor(list.length);
    const keep = new Set(order.map((f) => f.key));
    hung.forEach((h, k) => { if (!keep.has(k)) { group.remove(h.o); h.el.remove(); hung.delete(k); } });
    order.forEach((f, i) => {
      const target = places[i]!.clone();
      const h = hung.get(f.key);
      if (h) { h.target = target; h.el.querySelector('b')!.textContent = f.label; return; }
      const o = new THREE.Object3D(); group.add(o);
      const orb = new THREE.Sprite(new THREE.SpriteMaterial({ map: orbTex, color: C.gold, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      orb.scale.setScalar(0.0001); o.add(orb);
      const el = document.createElement('div'); el.className = 'orn-label'; const b = document.createElement('b'); b.textContent = f.label; el.appendChild(b);
      const lab = new CSS2DObject(el); lab.position.set(0, 0.3, 0); o.add(lab);
      // the first friends appear after the intro; a friend who arrives while the tree is open flies in from below (decision 16)
      const delay = first ? intro + 0.6 + i * 0.12 : 0;
      group.updateMatrixWorld();   // newcomers start low in front of the camera, whatever way the tree has turned
      const from = first ? null : group.worldToLocal(new THREE.Vector3(0, -0.6, 3));
      o.position.copy(from ?? target);
      hung.set(f.key, { key: f.key, o, orb, el, from, t0: clock.elapsedTime + delay, landed: false, target, phase: Math.random() * 6.28 });
    });
    layoutGlass(order.length);
  };
  setFriends(friends, true);

  // making the tree (owner decision 28): a gold star lights on the tree for every answered question, with a few sparks
  const STARS = 10;
  const starPos = Array.from({ length: STARS }, (_, k) => {
    const f = 0.12 + ((k + 0.5) / STARS) * 0.7; const a = 0.9 + k * 2.399963; const r = radiusAt(f) * 0.96;
    return new THREE.Vector3(Math.cos(a) * r, f * H + 0.35, Math.sin(a) * r);
  });
  const starSprites = starPos.map((pos) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: orbTex, color: C.gold, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    sp.position.copy(pos); sp.scale.setScalar(0.0001); group.add(sp);
    return { sp, t0: -1 };
  });
  let starsLit = 0;
  const setStars = (n: number): void => {
    const want = Math.max(0, Math.min(STARS, n));
    for (let k = 0; k < STARS; k++) {
      const s = starSprites[k]!;
      if (k < want && s.t0 < 0) { s.t0 = clock.elapsedTime + (k >= starsLit ? 0 : -1); if (k >= starsLit) spawnSparks(s.sp.position); }
      if (k >= want) s.t0 = -1;
    }
    starsLit = want;
  };

  let yaw = 0.3; let vel = 0; let dragging = false; let lastX = 0; let idleSince = performance.now();
  const el = renderer.domElement;
  el.addEventListener('pointerdown', (e) => { dragging = true; lastX = e.clientX; vel = 0; el.setPointerCapture(e.pointerId); });
  el.addEventListener('pointermove', (e) => { if (!dragging) return; const dx = e.clientX - lastX; lastX = e.clientX; yaw += dx * 0.009; vel = dx * 0.009 * 60; idleSince = performance.now(); });
  const end = (): void => { dragging = false; idleSince = performance.now(); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);

  const fov0 = camera.fov;
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(fov0 / 2));
  const mats = [treeMat, garlandMat, burstMat];
  const resize = (): void => {
    const w = Math.max(container.clientWidth, 1); const h = Math.max(container.clientHeight, 1);
    renderer.setSize(w, h, false); composer.setSize(w, h);
    composer.setPixelRatio(Q.low ? Math.min(renderer.getPixelRatio(), 1) : renderer.getPixelRatio());
    bloom.resolution.set(w / 2, h / 2); labels.setSize(w, h);
    // the tree fits `frame` (a band of the canvas, in px from its top); a canvas larger than the tree keeps the glow's edges off screen
    const box = container.getBoundingClientRect(); const fr = opts.frame?.getBoundingClientRect();
    const top = fr ? Math.max(0, fr.top - box.top) : 0; const bottom = fr ? Math.min(h, fr.bottom - box.top) : h;
    const hr = Math.max(bottom - top, 1); const shift = (top + bottom) / 2 - h / 2;
    // a tight frame (owner decision 2026-12-19, variant v3): star to snow drift fill the band; the drift's and sparkles' far ends may leave the canvas
    const K = { h: 5.3, w: 4.3, y: 2.6 };
    const dist = Math.max((K.h * h) / (2 * tanHalf * hr), K.w / (2 * tanHalf * (w / h)));
    if (Math.abs(shift) < 0.5) { camera.clearViewOffset(); camera.fov = fov0; camera.aspect = w / h; }
    else {   // a taller virtual image whose centre is the band's centre; the canvas shows its window, same scale per pixel
      const full = h + 2 * Math.abs(shift);
      camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan((tanHalf * full) / h)); camera.aspect = w / full;
      camera.setViewOffset(w, full, 0, Math.abs(shift) - shift, w, h);
    }
    camera.position.set(0, K.y + 0.45, dist); camera.lookAt(0, K.y, 0); camera.updateProjectionMatrix();
    moon.position.x = Math.min(1.45, 0.8 + (w / h) * 1.4); moon.position.y = 4.7;   // close to the tree, so the tight frame never cuts it
    // point sprites are sized in pixels: on a small canvas (a phone) they must shrink with the tree, or the additive glow piles up into a white blob
    const fit = Math.min(Math.max(hr / 560, 0.4), 1.3);
    mats.forEach((m) => { (m.uniforms.uPixel as { value: number }).value = renderer.getPixelRatio() * fit; });
  };
  const ro = new ResizeObserver(resize); ro.observe(container); if (opts.frame) ro.observe(opts.frame); resize();

  let raf = 0; let visible = true;
  let snowShown = snowN * 0.45; let rays = 0; const bloom0 = bloom.strength;
  const guard = fpsGuard(() => { renderer.setPixelRatio(1); bloom.strength = Math.min(bloom.strength, 0.7); resize(); });
  const tmp = new THREE.Vector3(); const camDir = new THREE.Vector3();
  const frame = (now: number): void => {
    raf = requestAnimationFrame(frame);
    if (!visible || document.hidden) { clock.getDelta(); return; }
    const dt = Math.min(clock.getDelta(), 0.05); const t = clock.elapsedTime;
    guard(now);
    mats.forEach((m) => { (m.uniforms.uTime as { value: number }).value = t; });
    if (!dragging) { yaw += vel * dt; vel *= Math.pow(0.04, dt); if (now - idleSince > 1500) yaw += 0.2 * dt; }
    group.rotation.y = yaw;
    // the star, its burst and the sky decorations light up as the last particles land
    const lit = intro > 0 ? THREE.MathUtils.smoothstep(t, intro * 0.85, intro * 1.1) : 1;
    star.scale.setScalar(Math.max(lit * (1 + (1 - lit) * 0.6), 0.0001)); burst.scale.setScalar(Math.max(lit, 0.0001));
    moon.scale.setScalar(Math.max(lit, 0.0001)); moonHalo.material.opacity = 0.45 * lit;
    star.rotation.y = Math.sin(t * 0.9) * 0.5 + (1 - lit) * 6; star.position.y = H + 0.62 + Math.sin(t * 1.6) * 0.03; burst.position.y = star.position.y;
    moon.position.y = 4.7 + Math.sin(t * 0.7) * 0.06; starHalo.position.copy(star.position); moonHalo.position.set(moon.position.x + 0.2, moon.position.y, -0.2);
    sparkles.forEach((s) => { const u = s.userData as { base: number; phase: number }; s.scale.setScalar(Math.max(lit * u.base * (0.6 + 0.4 * Math.sin(t * 2.4 + u.phase)), 0.0001)); s.quaternion.copy(camera.quaternion); });
    const arr = snowGeo.getAttribute('position').array as Float32Array;
    for (let i = 0; i < snowN; i++) {
      const j = i * 3; arr[j + 1] = arr[j + 1]! - snowSpeed[i]! * dt; arr[j] = arr[j]! + Math.sin(t * 0.6 + i) * 0.1 * dt;
      if (arr[j + 1]! < -0.2) arr[j + 1] = BOX.y;
    }
    snowGeo.getAttribute('position').needsUpdate = true;
    camera.getWorldDirection(camDir);   // a label shows only on the side that faces the camera
    const front = (o: THREE.Object3D): boolean => { o.getWorldPosition(tmp); tmp.y = 0; return tmp.normalize().dot(camDir) < -0.1; };
    // tier decorations ease in (decision 14): garland at 5, full snow at 15, star rays at 25, everything at 40
    const ease = 1 - Math.pow(0.02, dt);
    const gOp = garlandMat.uniforms.uOpacity as { value: number }; gOp.value += ((dress.garland ? 1.15 : 0.62) - gOp.value) * ease;
    snowShown += ((dress.snow ? snowN : Math.round(snowN * 0.45)) - snowShown) * ease; snowGeo.setDrawRange(0, Math.round(snowShown));
    rays += ((dress.starRays ? 1 : 0) - rays) * ease;
    starHalo.scale.setScalar(2.6 + rays * 1.4); starHalo.material.opacity = (0.6 + rays * 0.25) * lit; burst.scale.multiplyScalar(1 + rays * 0.5);
    bloom.strength += ((dress.full ? bloom0 + 0.25 : bloom0) - bloom.strength) * ease;
    for (const h of hung.values()) {
      const age = t - h.t0;
      if (age < 0) { h.el.classList.add('hidden'); continue; }
      if (h.from && age < 0.9) {   // the flight: a lifted arc from below into the place
        const k = age / 0.9; const e = 1 - Math.pow(1 - k, 3);
        h.o.position.lerpVectors(h.from, h.target, e); h.o.position.y += Math.sin(k * Math.PI) * 0.9;
      } else {
        if (!h.landed) { h.landed = true; h.o.position.copy(h.target); h.el.classList.add('land'); if (h.from || age < 1.2) spawnSparks(h.target); if (h.from) opts.onLand?.(); }
        h.o.position.lerp(h.target, ease * 0.5);   // a better score elsewhere moves the bauble smoothly to its new place
      }
      const grow = Math.min(age / 0.5, 1); const pop = grow < 1 ? 1 + Math.sin(grow * Math.PI) * 0.5 : 1;
      h.orb.scale.setScalar(Math.max(0.32 * grow * pop * (1 + 0.06 * Math.sin(t * 2 + h.phase)), 0.0001));
      h.el.classList.toggle('hidden', !h.landed || !front(h.o));
    }
    for (const s of starSprites) {
      if (s.t0 < 0) { s.sp.scale.setScalar(0.0001); continue; }
      const k = Math.min((t - s.t0) / 0.5, 1); const pop = k < 1 ? 1 + Math.sin(k * Math.PI) * 0.6 : 1;
      s.sp.scale.setScalar(Math.max(0.2 * k * pop * (1 + 0.1 * Math.sin(t * 3 + s.sp.position.x * 5)), 0.0001));
    }
    for (const g of glass) { const on = lit > 0.95 && front(g.o); g.el.classList.toggle('hidden', !on); g.el.tabIndex = on && opts.onPlace ? 0 : -1; }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const sp = sparks[i]!; const age = t - sp.t0; const g = sp.pts.geometry; const u = g.userData as { v: Float32Array; at: THREE.Vector3 };
      const pos = g.getAttribute('position').array as Float32Array;
      for (let j = 0; j < pos.length; j += 3) { pos[j] = u.at.x + u.v[j]! * age; pos[j + 1] = u.at.y + u.v[j + 1]! * age - age * age * 0.6; pos[j + 2] = u.at.z + u.v[j + 2]! * age; }
      g.getAttribute('position').needsUpdate = true; (sp.pts.material as THREE.PointsMaterial).opacity = Math.max(0, 1 - age / 0.8);
      if (age > 0.8) { group.remove(sp.pts); g.dispose(); (sp.pts.material as THREE.Material).dispose(); sparks.splice(i, 1); }
    }
    if (ribbonEl) ribbonEl.classList.toggle('hidden', lit < 0.95);
    composer.render(); labels.render(scene, camera);
  };
  raf = requestAnimationFrame(frame);
  const io = new IntersectionObserver(([e]) => { visible = e?.isIntersecting ?? true; }); io.observe(container);

  return {
    setFriends: (list) => setFriends(list),
    setStars,
    setRibbon,
    setPlaceLabel,
    skipIntro() { intro = 0; [treeMat, garlandMat].forEach((m) => { (m.uniforms.uIntro as { value: number }).value = 0; }); hung.forEach((h) => { h.t0 = Math.min(h.t0, clock.elapsedTime); }); },
    dispose() {
      cancelAnimationFrame(raf); ro.disconnect(); io.disconnect();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (mat) (Array.isArray(mat) ? mat : [mat]).forEach((x) => x.dispose());
      });
      orbTex.dispose(); sparkTex.dispose(); haloTex.dispose();
      composer.dispose(); renderer.dispose(); renderer.domElement.remove(); labels.domElement.remove();
    },
  };
}
