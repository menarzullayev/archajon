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
import { C, H, R0, TIERS, col, rnd, glowMaterial, pointsGeometry, radialTexture, sparkleShape, type Dot, type Quality } from './sceneKit.ts';
import { buildStar, buildSky, resolveSky, type SkyCtx, type SkyOptions } from './sky.ts';
import { layoutLabels, type BallLabel } from './labelLayout.ts';
import { letterTexture, loadFriendAvatar } from './avatar.ts';

export type { Quality };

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

/** Radius of the three-tier silhouette; f runs from 0 (base) to 1 (tip). */
function radiusAt(f: number): number {
  const t = f * TIERS; const u = t - Math.floor(t);
  return R0 * Math.pow(1 - f, 0.92) * (0.5 + 0.5 * Math.pow(1 - u, 0.75)) + 0.02;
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

/** Friend count -> label/ball density tier. */
const densityOf = (n: number): 0 | 25 | 40 => (n >= 40 ? 40 : n >= 25 ? 25 : 0);

/** Outer ball diameter on screen (px) on a 390 px wide frame: 38 / 32 / 28 px, so the photo inside the 2 px gold rim
 *  is 34 / 28 / 24 px. Larger frames scale up with the width; smaller ones down. */
function ballOuterPx(density: number): number {
  return density >= 40 ? 28 : density >= 25 ? 32 : 38;
}

/** Gold ball texture for friends without a photo (same disc size as the photo balls, with a thin gold rim). */
function goldBallTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(50, 46, 4, 64, 64, 64);
  g.addColorStop(0, '#ffe7a0'); g.addColorStop(0.32, '#f7c14d'); g.addColorStop(0.78, '#e0961c'); g.addColorStop(1, '#a9620d');
  x.fillStyle = g; x.beginPath(); x.arc(64, 64, 64, 0, Math.PI * 2); x.fill();
  x.lineWidth = 7.6; x.strokeStyle = '#ffe08a'; x.beginPath(); x.arc(64, 64, 60.2, 0, Math.PI * 2); x.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

const shortenLabel = (s: string): string => { const ch = [...s]; return ch.length > 6 ? `${ch.slice(0, 6).join('')}…` : s; };

/** `n` places spread over the visible tree body on the first screen (golden-angle spiral), highest first: place 0 is for the best guesser.
 *  From just under the owner's ribbon (f = 0.85) down to 82% of the tree height from the top (f = 0.18); the bottom panel covers
 *  below that. Slots are spread evenly by area (density proportional to the tree radius at that height), so the wider lower tiers
 *  get more places, and each next place turns by the golden angle so neighbours sit on different sides. */
export function ornamentSlots(n: number): THREE.Vector3[] {
  const TOP = 0.85;
  const BOTTOM = 0.18;
  const STEPS = 512;
  const cum = new Float64Array(STEPS + 1);
  for (let i = 1; i <= STEPS; i++) {
    const f0 = BOTTOM + ((i - 1) / STEPS) * (TOP - BOTTOM);
    const f1 = BOTTOM + (i / STEPS) * (TOP - BOTTOM);
    cum[i] = cum[i - 1]! + radiusAt((f0 + f1) / 2) * ((TOP - BOTTOM) / STEPS);
  }
  const total = cum[STEPS]!;
  const fAtAreaFromBottom = (area: number): number => {
    let lo = 0; let hi = STEPS;
    while (lo + 1 < hi) { const mid = (lo + hi) >> 1; if (cum[mid]! < area) lo = mid; else hi = mid; }
    const c0 = cum[lo]!; const c1 = cum[hi]!;
    const t = c1 > c0 ? (area - c0) / (c1 - c0) : 0;
    return BOTTOM + ((lo + t) / STEPS) * (TOP - BOTTOM);
  };
  return Array.from({ length: n }, (_, k) => {
    const fromTop = (k + 0.5) / n;
    const f = fAtAreaFromBottom(total * (1 - fromTop));
    const a = Math.PI / 2 - 0.3 + k * 2.399963;
    const r = radiusAt(f) * 1.02 + 0.05;
    return new THREE.Vector3(Math.cos(a) * r, f * H + 0.35, Math.sin(a) * r);
  });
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
  /** Star and sky styles (owner decision 29: defaults are the particle star and the aurora sky; the other styles stay as options for a later premium choice, not exposed in any UI yet). */
  sky?: SkyOptions;
}

/** Software rasterisers (SwiftShader/llvmpipe and friends) are far slower than a GPU: use the cheap scene from the start. */
function isSoftwareRenderer(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    return /swiftshader|llvmpipe|software|basic render/i.test(name);
  } catch { return false; }
}

/** Draws the tree into `container` (it must have a size) with `friends` already hanging. Throws when WebGL cannot start: the caller keeps the flat tree. */
export function createGlowScene(container: HTMLElement, friends: readonly Friend[] = [], opts: GlowOptions = {}): GlowScene {
  const Q = detectQuality();
  const bg = opts.bg ?? C.bg;
  let intro = Q.reduced ? 0 : Math.max(0, opts.intro ?? 0);
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', alpha: false });
  if (!Q.low && isSoftwareRenderer(renderer.getContext())) { Q.low = true; Q.pixelRatio = 1; }
  renderer.setPixelRatio(Q.pixelRatio); renderer.setClearColor(bg, 1);
  renderer.domElement.className = 'glow-canvas';
  container.appendChild(renderer.domElement);
  const labels = new CSS2DRenderer(); labels.domElement.className = 'glow-labels';
  container.appendChild(labels.domElement);
  const leadersSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  leadersSvg.setAttribute('class', 'glow-leaders');
  leadersSvg.setAttribute('aria-hidden', 'true');
  container.appendChild(leadersSvg);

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

  const burstMat = glowMaterial(0.07, 0.9, Q.pixelRatio);
  const burst = new THREE.Points(pointsGeometry(Array.from({ length: Q.low ? 90 : 180 }, () => {
    const d = new THREE.Vector3().randomDirection();
    return { pos: [d.x * 0.5, d.y * 0.5, d.z * 0.5] as [number, number, number], color: col(C.gold), scale: rnd(0.5, 1.1), speed: rnd(2, 5) };
  })), burstMat);
  burst.position.set(0, H + 0.62, 0); scene.add(burst);

  const haloTex = radialTexture(256, [[0, 1], [0.18, 0.55], [0.4, 0.2], [0.7, 0.05], [1, 0]], true);
  const extraMats: THREE.ShaderMaterial[] = [];
  const { star: starStyle, sky: skyStyle } = resolveSky(opts);
  const skyCtx: SkyCtx = { scene, camera, haloTex, Q, burst, registerMat: (m) => extraMats.push(m) };
  const starCtl = buildStar(starStyle, skyCtx);
  const skyCtl = buildSky(skyStyle, skyCtx);
  const sparkles: THREE.Mesh[] = [];
  if (skyStyle !== 'aurora' && skyStyle !== 'none') {
    const sparkleGeo = new THREE.ShapeGeometry(sparkleShape(0.2));
    const sparkleMat = new THREE.MeshBasicMaterial({ color: col(C.gold).multiplyScalar(1.1), side: THREE.DoubleSide });
    ([[-2.2, 4.3, 0.4, 1], [2.6, 2.4, 0.3, 0.8], [-2.6, 1.8, 0.3, 0.7]] as const).forEach(([x, y, z, s], i) => {
      const m = new THREE.Mesh(sparkleGeo, sparkleMat); m.position.set(x, y, z); m.userData = { base: s, phase: i * 1.7 }; scene.add(m); sparkles.push(m);
    });
  }

  const snowN = Q.low ? 120 : 320; const BOX = { x: 10, y: 9, z: 8 };
  const snowPos = new Float32Array(snowN * 3); const snowSpeed = new Float32Array(snowN);
  for (let i = 0; i < snowN; i++) {
    snowPos[i * 3] = (Math.random() - 0.5) * BOX.x; snowPos[i * 3 + 1] = Math.random() * BOX.y; snowPos[i * 3 + 2] = (Math.random() - 0.5) * BOX.z; snowSpeed[i] = rnd(0.25, 0.7);
  }
  const snowGeo = new THREE.BufferGeometry(); snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
  scene.add(new THREE.Points(snowGeo, new THREE.PointsMaterial({ map: radialTexture(128, [[0, 1], [1, 0]]), size: 0.09, transparent: true, depthWrite: false, opacity: 0.8, blending: THREE.AdditiveBlending, color: 0xdbf2f3 })));

  // THREE.Clock is deprecated: a tiny clock with the same two reads
  const clock = { elapsedTime: 0, last: performance.now(), getDelta(): number { const n = performance.now(); const d = (n - this.last) / 1000; this.last = n; this.elapsedTime += d; return d; } };
  // the owner's ribbon (decision 11): under the star, facing the camera, not turning with the tree; keeps its main position (decision 29)
  let ribbonEl: HTMLElement | null = null;
  let ribbonObj: CSS2DObject | null = null;
  let layoutDirty = true;
  let friendCount = 0;
  let lastW = 1;
  let lastH = 1;
  let lastLayoutAt = 0;
  let lastLayoutYaw = 0;
  const setRibbon = (text: string | undefined): void => {
    if (!text) {
      if (ribbonObj) scene.remove(ribbonObj);
      ribbonEl?.remove();
      ribbonObj = null; ribbonEl = null;
      layoutDirty = true;
      return;
    }
    if (!ribbonEl) {
      ribbonEl = document.createElement('div'); ribbonEl.className = 'orn-ribbon'; ribbonEl.dataset.testid = 'tree-ribbon';
      ribbonEl.appendChild(document.createElement('span'));
      ribbonObj = new CSS2DObject(ribbonEl); ribbonObj.position.set(0, H + 0.62 - 0.56, 0.4); scene.add(ribbonObj);
    }
    ribbonEl.firstElementChild!.textContent = text;
    layoutDirty = true;
  };
  setRibbon(opts.ribbon);

  // friends' baubles (decisions 12-17, 32): gold glowing spheres with a name tag on places ordered by score; empty places are glass "?"
  const orbTex = radialTexture(128, [[0, 1], [0.2, 0.95], [0.45, 0.45], [0.75, 0.08], [1, 0]], true);
  const glowTex = radialTexture(128, [[0, 0.7], [0.3, 0.42], [0.55, 0.18], [0.8, 0.05], [1, 0]], true);
  const goldTex = goldBallTexture();
  const sparkTex = radialTexture(64, [[0, 1], [1, 0]], true);
  interface Hung {
    key: string; label: string; o: THREE.Object3D; orb: THREE.Sprite; base: THREE.Sprite; baseMat: THREE.SpriteMaterial; el: HTMLElement; anchor: HTMLElement;
    from: THREE.Vector3 | null; t0: number; landed: boolean; target: THREE.Vector3; phase: number;
    photo: string | null; hidden: boolean; rimFrac: number;
    face: THREE.Sprite; faceMat: THREE.SpriteMaterial; avatarTex: THREE.Texture | null; avatarSeq: number;
    letter: THREE.Sprite | null; letterMat: THREE.SpriteMaterial | null; letterTex: THREE.Texture | null;
    fullW: number; fullH: number; shortW: number; shortH: number; measuredDensity: number; faceKind: string;
  }
  const hung = new Map<string, Hung>();
  const disposeHung = (h: Hung): void => {
    h.avatarSeq++;
    h.faceMat.map = null;
    h.faceMat.dispose();
    h.baseMat.dispose();
    if (h.avatarTex) { h.avatarTex.dispose(); h.avatarTex = null; }
    if (h.letterMat) { h.letterMat.dispose(); h.letterMat = null; }
    if (h.letterTex) { h.letterTex.dispose(); h.letterTex = null; }
  };
  const setLetter = (h: Hung, label: string): void => {
    if (h.letter) { h.o.remove(h.letter); h.letterMat?.dispose(); h.letterTex?.dispose(); h.letter = null; h.letterMat = null; h.letterTex = null; }
    if (h.hidden) return;
    const ltex = letterTexture(label);
    const lmat = new THREE.SpriteMaterial({ map: ltex, transparent: true, depthWrite: false, depthTest: false });
    const ls = new THREE.Sprite(lmat); ls.scale.setScalar(0.0001); ls.renderOrder = 3; ls.visible = false; h.o.add(ls);
    h.letter = ls; h.letterMat = lmat; h.letterTex = ltex;
  };
  const applyAvatar = (h: Hung, f: Friend, force = false): void => {
    const photo = f.photo ?? null; const hidden = f.hidden === true;
    const rimFrac = 2 / ballOuterPx(densityOf(friendCount));
    if (!force && h.photo === photo && h.hidden === hidden && h.rimFrac === rimFrac) return;
    h.photo = photo; h.hidden = hidden; h.rimFrac = rimFrac;
    const seq = ++h.avatarSeq;
    h.faceMat.map = null; h.faceMat.needsUpdate = true;
    if (h.avatarTex) { h.avatarTex.dispose(); h.avatarTex = null; }
    setLetter(h, f.label);
    if (hidden || !photo) return;
    // weak devices still show photos, at 64 px; the scene is never blocked by the request
    void loadFriendAvatar({ photo, hidden: false }, { size: Q.low ? 64 : 128, rim: rimFrac }).then((tex) => {
      const cur = hung.get(h.key);
      if (cur !== h || h.avatarSeq !== seq) { tex?.dispose(); return; }
      if (!tex) return;   // letter stays
      if (h.avatarTex) h.avatarTex.dispose();
      h.avatarTex = tex;
      h.faceMat.map = tex; h.faceMat.needsUpdate = true;
    }).catch(() => undefined);
  };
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
    friendCount = list.length;
    layoutDirty = true;
    labels.domElement.dataset.density = String(densityOf(list.length));
    const cap = placesFor(list.length);
    if (cap !== places.length) places = ornamentSlots(cap);
    dress = dressFor(list.length);
    const keep = new Set(order.map((f) => f.key));
    hung.forEach((h, k) => { if (!keep.has(k)) { group.remove(h.o); h.anchor.remove(); disposeHung(h); hung.delete(k); } });
    order.forEach((f, i) => {
      const target = places[i]!.clone();
      const h = hung.get(f.key);
      if (h) {
        h.target = target;
        if (h.label !== f.label) { h.label = f.label; h.el.querySelector('b')!.textContent = f.label; setLetter(h, f.label); h.measuredDensity = -1; }
        applyAvatar(h, f);
        layoutDirty = true;
        return;
      }
      const o = new THREE.Object3D(); group.add(o);
      const orb = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: C.gold, transparent: true, opacity: 0.7, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
      orb.scale.setScalar(0.0001); orb.renderOrder = 0; o.add(orb);
      const baseMat = new THREE.SpriteMaterial({ map: goldTex, transparent: true, depthWrite: false, depthTest: false });
      const base = new THREE.Sprite(baseMat); base.scale.setScalar(0.0001); base.renderOrder = 1; base.visible = false; o.add(base);
      const faceMat = new THREE.SpriteMaterial({ transparent: true, depthWrite: false, depthTest: false });
      const face = new THREE.Sprite(faceMat); face.scale.setScalar(0.0001); face.renderOrder = 2; face.visible = false; o.add(face);
      const anchor = document.createElement('div'); anchor.className = 'orn-label-anchor';
      const el = document.createElement('div'); el.className = 'orn-label'; const b = document.createElement('b'); b.textContent = f.label; el.appendChild(b); anchor.appendChild(el);
      const lab = new CSS2DObject(anchor); lab.position.set(0, 0, 0); o.add(lab);
      // the first friends appear after the intro; a friend who arrives while the tree is open flies in from below (decision 16)
      const delay = first ? intro + 0.6 + i * 0.12 : 0;
      group.updateMatrixWorld();   // newcomers start low in front of the camera, whatever way the tree has turned
      const from = first ? null : group.worldToLocal(new THREE.Vector3(0, -0.6, 3));
      o.position.copy(from ?? target);
      const item: Hung = {
        key: f.key, label: f.label, o, orb, base, baseMat, el, anchor, from, t0: clock.elapsedTime + delay, landed: false, target, phase: Math.random() * 6.28,
        photo: null, hidden: false, rimFrac: 0, face, faceMat, avatarTex: null, avatarSeq: 0, letter: null, letterMat: null, letterTex: null,
        fullW: 0, fullH: 0, shortW: 0, shortH: 0, measuredDensity: -1, faceKind: '',
      };
      hung.set(f.key, item);
      applyAvatar(item, f, true);
      layoutDirty = true;
    });
    layoutGlass(order.length);
  };
  setFriends(friends, true);
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    void document.fonts.ready.then(() => { hung.forEach((h) => { h.measuredDensity = -1; }); layoutDirty = true; });
  }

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

  // Smart name-tag layout (owner decision 32): recomputed on changes, on resize and while the tree turns.
  const proj = new THREE.Vector3();
  const setLabelText = (h: Hung, text: string): void => {
    const b = h.el.querySelector('b');
    if (b && b.textContent !== text) b.textContent = text;
  };
  const measureLabel = (h: Hung, density: number, maxW: number, charW: number, fallbackH: number): void => {
    if (h.measuredDensity === density && h.fullW > 0) return;
    const b = h.el.querySelector('b')!;
    const cur = b.textContent ?? h.label;
    b.textContent = h.label;
    h.fullW = h.el.offsetWidth || Math.min(maxW, Math.max(24, 18 + [...h.label].length * charW));
    h.fullH = h.el.offsetHeight || fallbackH;
    const short = shortenLabel(h.label);
    b.textContent = short;
    h.shortW = h.el.offsetWidth || Math.min(maxW, Math.max(24, 18 + [...short].length * charW));
    h.shortH = h.el.offsetHeight || fallbackH;
    b.textContent = cur;
    h.measuredDensity = density;
  };
  const computeLayout = (): void => {
    layoutDirty = false;
    lastLayoutAt = performance.now();
    lastLayoutYaw = yaw;
    const frame = { x: 0, y: 0, w: lastW, h: lastH };
    if (frame.w <= 1 || frame.h <= 1) { leadersSvg.replaceChildren(); return; }
    const box = container.getBoundingClientRect();
    let ribbonRect: { x: number; y: number; w: number; h: number } | null = null;
    if (ribbonEl) {
      const r = ribbonEl.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) ribbonRect = { x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height };
    }
    const density = densityOf(friendCount);
    const maxW = density >= 40 ? 58 : density >= 25 ? 80 : 112;
    const charW = density >= 40 ? 5.4 : density >= 25 ? 6.2 : 7.2;
    const fallbackH = density >= 40 ? 14 : density >= 25 ? 16 : 19;
    const ballR = (ballOuterPx(density) * (Math.max(lastW, 1) / 390)) / 2;
    const items: { h: Hung; x: number; y: number }[] = [];
    for (const h of hung.values()) {
      if (!h.landed) continue;
      h.o.getWorldPosition(proj);
      proj.project(camera);
      if (!Number.isFinite(proj.x) || !Number.isFinite(proj.y)) continue;
      const px = (proj.x * 0.5 + 0.5) * lastW;
      const py = (-proj.y * 0.5 + 0.5) * lastH;
      measureLabel(h, density, maxW, charW, fallbackH);
      const rText = ballR.toFixed(2);
      if (h.anchor.dataset.r !== rText) h.anchor.dataset.r = rText;
      items.push({ h, x: px, y: py });
    }
    leadersSvg.replaceChildren();
    if (items.length === 0) return;
    const shortened = new Set<string>();
    const makeBalls = (): BallLabel[] => items.map(({ h, x, y }) => {
      const short = shortened.has(h.key);
      return { id: h.key, x, y, w: short ? h.shortW : h.fullW, h: short ? h.shortH : h.fullH, r: ballR };
    });
    let balls = makeBalls();
    let placements = layoutLabels({ balls, ribbon: ribbonRect, frame });
    if (density >= 40) {
      // smallest style is already applied by CSS; if a tag still cannot be placed without covering a ball,
      // shorten it to the first 6 letters + "…" and try again before giving up (never hide it)
      for (let pass = 0; pass < 2; pass++) {
        const conflicts = placements.filter((p) => p.conflict && !shortened.has(p.id));
        if (conflicts.length === 0) break;
        let changed = false;
        for (const p of conflicts) {
          const it = items.find((i) => i.h.key === p.id);
          if (it && it.h.shortW < it.h.fullW - 0.5) { shortened.add(p.id); changed = true; }
        }
        if (!changed) break;
        balls = makeBalls();
        placements = layoutLabels({ balls, ribbon: ribbonRect, frame });
      }
    }
    for (const { h } of items) setLabelText(h, shortened.has(h.key) ? shortenLabel(h.label) : h.label);
    const byId = new Map(placements.map((p) => [p.id, p]));
    for (const { h, x: bx, y: by } of items) {
      const p = byId.get(h.key);
      if (!p) continue;
      const cx = p.x + p.w / 2; const cy = p.y + p.h / 2;
      h.el.style.setProperty('--lx', `${(cx - bx).toFixed(2)}px`);
      h.el.style.setProperty('--ly', `${(cy - by).toFixed(2)}px`);
      if (p.leader) {
        const ex = Math.max(p.x, Math.min(p.x + p.w, bx));
        const ey = Math.max(p.y, Math.min(p.y + p.h, by));
        const dx = ex - bx; const dy = ey - by; const len = Math.hypot(dx, dy) || 1;
        const sx = bx + (dx / len) * ballR; const sy = by + (dy / len) * ballR;
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('class', 'glow-leader');
        line.setAttribute('x1', sx.toFixed(2)); line.setAttribute('y1', sy.toFixed(2));
        line.setAttribute('x2', ex.toFixed(2)); line.setAttribute('y2', ey.toFixed(2));
        leadersSvg.appendChild(line);
      }
    }
  };

  const fov0 = camera.fov;
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(fov0 / 2));
  const mats = [treeMat, garlandMat, burstMat, ...extraMats];
  const resize = (): void => {
    const w = Math.max(container.clientWidth, 1); const h = Math.max(container.clientHeight, 1);
    renderer.setSize(w, h, false); composer.setSize(w, h);
    composer.setPixelRatio(Q.low ? Math.min(renderer.getPixelRatio(), 1) : renderer.getPixelRatio());
    bloom.resolution.set(w / 2, h / 2); labels.setSize(w, h);
    lastW = w; lastH = h; layoutDirty = true;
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
    camera.position.set(0, K.y + 0.45, dist); camera.lookAt(0, K.y, 0); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    skyCtl.resize(w, h);
    // point sprites are sized in pixels: on a small canvas (a phone) they must shrink with the tree, or the additive glow piles up into a white blob
    const fit = Math.min(Math.max(hr / 560, 0.4), 1.3);
    mats.forEach((m) => { (m.uniforms.uPixel as { value: number }).value = renderer.getPixelRatio() * fit; });
  };
  const ro = new ResizeObserver(resize); ro.observe(container); if (opts.frame) ro.observe(opts.frame); resize();

  let raf = 0; let visible = true;
  let snowShown = snowN * 0.45; let rays = 0; const bloom0 = bloom.strength;
  const guard = fpsGuard(() => { renderer.setPixelRatio(1); bloom.strength = Math.min(bloom.strength, 0.7); resize(); });
  const tmp = new THREE.Vector3(); const camDir = new THREE.Vector3();
  const ballPos = new THREE.Vector3(); const viewPos = new THREE.Vector3();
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
    const ease = 1 - Math.pow(0.02, dt);
    rays += ((dress.starRays ? 1 : 0) - rays) * ease;
    burst.scale.setScalar(Math.max(lit * (1 + rays * 0.5), 0.0001));
    burst.position.copy(starCtl.anchor);
    starCtl.update(t, dt, lit, rays);
    skyCtl.update(t, dt, lit);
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
    const gOp = garlandMat.uniforms.uOpacity as { value: number }; gOp.value += ((dress.garland ? 1.15 : 0.62) - gOp.value) * ease;
    snowShown += ((dress.snow ? snowN : Math.round(snowN * 0.45)) - snowShown) * ease; snowGeo.setDrawRange(0, Math.round(snowShown));
    bloom.strength += ((dress.full ? bloom0 + 0.25 : bloom0) - bloom.strength) * ease;
    const targetPx = ballOuterPx(densityOf(friendCount)) * (Math.max(lastW, 1) / 390);
    for (const h of hung.values()) {
      const age = t - h.t0;
      if (age < 0) { h.el.classList.add('hidden'); continue; }
      if (h.from && age < 0.9) {   // the flight: a lifted arc from below into the place
        const k = age / 0.9; const e = 1 - Math.pow(1 - k, 3);
        h.o.position.lerpVectors(h.from, h.target, e); h.o.position.y += Math.sin(k * Math.PI) * 0.9;
      } else {
        if (!h.landed) { h.landed = true; layoutDirty = true; h.o.position.copy(h.target); h.el.classList.add('land'); if (h.from || age < 1.2) spawnSparks(h.target); if (h.from) opts.onLand?.(); }
        h.o.position.lerp(h.target, ease * 0.5);   // a better score elsewhere moves the bauble smoothly to its new place
      }
      // constant on-screen ball size per density (independent of depth), so photos stay readable at 8/25/40
      h.o.getWorldPosition(ballPos);
      viewPos.copy(ballPos).applyMatrix4(camera.matrixWorldInverse);
      const depth = Math.max(0.1, -viewPos.z);
      const pxPerWorld = ((lastH / 2) * camera.projectionMatrix.elements[5]!) / depth;
      const grow = Math.min(age / 0.5, 1); const pop = grow < 1 ? 1 + Math.sin(grow * Math.PI) * 0.5 : 1;
      const bs = Math.max((targetPx / pxPerWorld) * grow * pop * (1 + 0.06 * Math.sin(t * 2 + h.phase)), 0.0001);
      h.orb.scale.setScalar(bs * 1.75);
      h.base.scale.setScalar(bs);
      h.face.scale.setScalar(bs);
      h.base.visible = !h.faceMat.map;
      h.face.visible = !!h.faceMat.map;
      if (h.letter) {
        h.letter.scale.setScalar(Math.max(bs * 0.62, 0.0001));
        h.letter.visible = !h.hidden && !h.faceMat.map;
      }
      const kind = h.hidden ? 'anon' : h.faceMat.map ? 'photo' : 'letter';
      if (h.faceKind !== kind) { h.faceKind = kind; h.anchor.dataset.face = kind; }
      h.el.classList.toggle('hidden', !h.landed);   // every name label stays visible (owner decision 32)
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
    const nowMs = performance.now();
    // labels are positioned instantly (no CSS transition on their offset), so while the tree turns the layout follows the balls closely
    if (layoutDirty || nowMs - lastLayoutAt > 250 || Math.abs(yaw - lastLayoutYaw) > 0.003) computeLayout();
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
      starCtl.dispose(); skyCtl.dispose();
      hung.forEach((h) => { h.anchor.remove(); disposeHung(h); });
      hung.clear();
      leadersSvg.remove();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (mat) (Array.isArray(mat) ? mat : [mat]).forEach((x) => x.dispose());
      });
      orbTex.dispose(); glowTex.dispose(); goldTex.dispose(); sparkTex.dispose(); haloTex.dispose();
      composer.dispose(); renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove(); labels.domElement.remove();
    },
  };
}
