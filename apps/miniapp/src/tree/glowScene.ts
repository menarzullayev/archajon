// The glowing particle tree (owner decision 2026-12-19: the landing hero's tree is the Mini App tree). Same scene as apps/landing/src/glow-scene.ts,
// plus: a background colour option, and an intro in which the particles fly in and build the tree from the bottom up before the star lights.
// Loaded lazily by Tree.tsx only when WebGL2 works and the person has not asked for less motion.
import * as THREE from 'three';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { dressFor, friendSlots, hangingOrder, placesFor, type CelebrateTier, type Friend, type Spot } from './tiers.ts';
import { C, H, R0, TIERS, col, rnd, glowMaterial, pointsGeometry, radialTexture, sparkleShape, type Dot, type Quality } from './sceneKit.ts';
import { buildStar, buildSky, resolveSky, type SkyCtx, type SkyOptions } from './sky.ts';
import { layoutLabels, type BallLabel } from './labelLayout.ts';
import { levelOf, treeLife } from '../flows/levels.ts';
import { glyphTexture, letterTexture, loadFriendAvatar } from './avatar.ts';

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

/** Outer ball diameter on screen (px) on a 390 px wide frame: 30 / 25 / 22 px (owner 2026-12-20: 38 px hid the tree's shape),
 *  so the photo inside the 2 px gold rim is 26 / 21 / 18 px. Larger frames scale up with the width; smaller ones down. */
function ballOuterPx(density: number): number {
  return density >= 40 ? 22 : density >= 25 ? 25 : 30;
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
  /** The gold ribbon under the star; none when empty. */
  setRibbon(text: string | undefined): void;
  /** How alive the tree is: the friends who guessed it (idea 7). Undefined: a sample tree in full colour. */
  setGrowth(friends: number | undefined): void;
  /** The accessible name of every empty "?" place. */
  setPlaceLabel(label: string): void;
  /** Owner decision 33: the tier moment (camera dolly, the new decoration assembling from particles, fireworks). No-op under reduced motion. */
  celebrate(tier: CelebrateTier): void;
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
  /** Idea 46: the daylight scene. The canvas is transparent over a bright CSS sky, every light is drawn with normal blending, no bloom. */
  day?: boolean;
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
  const day = opts.day === true;
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', alpha: day });
  if (!Q.low && isSoftwareRenderer(renderer.getContext())) { Q.low = true; Q.pixelRatio = 1; }
  renderer.setPixelRatio(Q.pixelRatio); renderer.setClearColor(bg, day ? 0 : 1);
  renderer.domElement.className = 'glow-canvas';
  container.appendChild(renderer.domElement);
  // the sky dims softly behind the additive glow during the tier moment (the canvas is screen-blended over this layer)
  const dimEl = document.createElement('div');
  dimEl.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:0;opacity:0;background:radial-gradient(ellipse 75% 60% at 50% 40%,rgba(0,8,10,0.42) 0%,rgba(0,5,7,0.62) 65%,rgba(0,2,3,0.82) 100%)';
  container.insertBefore(dimEl, renderer.domElement);
  renderer.domElement.style.position = 'relative'; renderer.domElement.style.zIndex = '1';
  const labels = new CSS2DRenderer(); labels.domElement.className = 'glow-labels';
  container.appendChild(labels.domElement);
  const leadersSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  leadersSvg.setAttribute('class', 'glow-leaders');
  leadersSvg.setAttribute('aria-hidden', 'true');
  leadersSvg.style.transition = 'opacity 0.2s';
  container.appendChild(leadersSvg);

  const scene = new THREE.Scene(); scene.background = day ? null : col(bg);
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
  const { star: starStyle, sky: nightSky } = resolveSky(opts);
  const skyStyle = day ? 'none' : nightSky;   // by day the CSS draws the sky; the 3D sky styles are night lights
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
  const snowMat = new THREE.PointsMaterial({ map: radialTexture(128, [[0, 1], [1, 0]]), size: 0.09, transparent: true, depthWrite: false, opacity: 0.8, blending: THREE.AdditiveBlending, color: 0xdbf2f3 });
  scene.add(new THREE.Points(snowGeo, snowMat));

  // idea 46: by day every additive light turns into a normal one (on a bright sky added light washes out to white), and the glow
  // shader draws solid needles. Things made later (friends, the tier moment) are caught every 30 frames.
  let dayTick = 0;
  const dayify = (): void => {
    scene.traverse((o) => {
      const mats = (o as THREE.Mesh).material;
      for (const m of (Array.isArray(mats) ? mats : mats ? [mats] : []) as THREE.Material[]) {
        if (m.blending === THREE.AdditiveBlending) { m.blending = THREE.NormalBlending; m.needsUpdate = true; }
        const u = (m as THREE.ShaderMaterial).uniforms?.['uDay'];
        if (u && u.value !== 1) u.value = 1;
      }
    });
  };
  if (day) { snowMat.color.set('#ffffff'); snowMat.size = 0.11; snowMat.opacity = 0.95; dayify(); }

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
      ribbonEl = document.createElement('div'); ribbonEl.className = 'orn-ribbon'; ribbonEl.dataset.testid = 'tree-ribbon'; ribbonEl.dir = 'auto';
      const ribbonText = document.createElement('span'); ribbonText.dir = 'auto'; ribbonEl.appendChild(ribbonText);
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
  // celebration particles (fireworks, trails, decoration arrival): per-particle colour, alpha and size, white-hot cores
  const fxMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uPixel: { value: 1 } },
    vertexShader: `uniform float uTime; uniform float uPixel; attribute vec3 aColor; attribute float aAlpha; attribute float aSize; varying vec3 vC; varying float vA;
      void main(){ vC = aColor; vA = aAlpha; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = aSize * uPixel * (300.0 / max(-mv.z, 0.1)); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec3 vC; varying float vA;
      void main(){ float d = length(gl_PointCoord - 0.5); float core = 1.0 - smoothstep(0.0, 0.30, d); float glow = exp(-d * 5.5); float a = (core + glow * 0.5) * vA;
        if (a < 0.01) discard; vec3 c = vC * (core * 1.1 + glow * 0.85) + vec3(1.0, 0.95, 0.85) * core * 0.35; gl_FragColor = vec4(c * a, a); }`,
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
  });
  interface Hung {
    key: string; label: string; o: THREE.Object3D; orb: THREE.Sprite; base: THREE.Sprite; baseMat: THREE.SpriteMaterial; el: HTMLElement; anchor: HTMLElement;
    from: THREE.Vector3 | null; t0: number; landed: boolean; target: THREE.Vector3; phase: number;
    photo: string | null; hidden: boolean; rimFrac: number;
    face: THREE.Sprite; faceMat: THREE.SpriteMaterial; avatarTex: THREE.Texture | null; avatarSeq: number;
    letter: THREE.Sprite | null; letterMat: THREE.SpriteMaterial | null; letterTex: THREE.Texture | null;
    fullW: number; fullH: number; shortW: number; shortH: number; measuredDensity: number; faceKind: string; glyph: string | undefined; quiet: boolean;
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
    if (!force && h.photo === photo && h.hidden === hidden && h.rimFrac === rimFrac && h.glyph === f.glyph) return;
    h.glyph = f.glyph; h.photo = photo; h.hidden = hidden; h.rimFrac = rimFrac;
    const seq = ++h.avatarSeq;
    h.faceMat.map = null; h.faceMat.needsUpdate = true;
    if (h.avatarTex) { h.avatarTex.dispose(); h.avatarTex = null; }
    setLetter(h, f.label);
    if (f.glyph) { h.avatarTex = glyphTexture(f.glyph); h.faceMat.map = h.avatarTex; return; }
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
  const glass: { o: THREE.Object3D; el: HTMLButtonElement; covered: boolean }[] = [];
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
  let taken = new Set<number>();   // the places the friends hang on (friendSlots); the glass "?" takes the others
  const layoutGlass = (): void => {
    glass.forEach((g) => { group.remove(g.o); g.el.remove(); }); glass.length = 0;
    if (!opts.places) return;
    places.filter((_, k) => !taken.has(k)).forEach((pos, i) => {
      const el = document.createElement('button'); el.type = 'button'; el.className = 'orn-place'; el.textContent = '?';
      el.style.setProperty('--d', `${((i * 1.37) % 6).toFixed(2)}s`); el.style.setProperty('--k', `${(6 + ((i * 2.1) % 5)).toFixed(2)}s`);
      if (placeLabel) el.setAttribute('aria-label', placeLabel);
      if (opts.onPlace) el.addEventListener('click', () => opts.onPlace?.()); else el.classList.add('still');   // a friend's tree: only a sign
      const o = new THREE.Object3D(); o.position.copy(pos); o.add(new CSS2DObject(el)); group.add(o); glass.push({ o, el, covered: false });
    });
  };
  const setPlaceLabel = (label: string): void => {
    placeLabel = label;
    glass.forEach((g) => { if (label) g.el.setAttribute('aria-label', label); else g.el.removeAttribute('aria-label'); });
  };
  const onFront = ({ f, a }: Spot): THREE.Vector3 => { const r = radiusAt(f) * 1.02 + 0.05; return new THREE.Vector3(Math.sin(a) * r, f * H + 0.35, Math.cos(a) * r); };
  let sways = false;   // balls on fixed front spots: the tree must not carry them to the back
  const setFriends = (list: readonly Friend[], first = false): void => {
    sways = list.some((f) => f.spot);
    const order = hangingOrder(list);
    friendCount = list.length;
    layoutDirty = true;
    labels.domElement.dataset.density = String(densityOf(list.length));
    const cap = placesFor(list.length);
    if (cap !== places.length) places = ornamentSlots(cap);
    dress = dressFor(list.length);
    const keep = new Set(order.map((f) => f.key));
    hung.forEach((h, k) => { if (!keep.has(k)) { group.remove(h.o); h.anchor.remove(); disposeHung(h); hung.delete(k); } });
    const slots = friendSlots(order.length, places.length);
    taken = new Set(slots);
    order.forEach((f, i) => {
      const target = f.spot ? onFront(f.spot) : places[slots[i]!]!.clone();
      const h = hung.get(f.key);
      if (h) {
        h.target = target;
        if (h.label !== f.label) { h.label = f.label; h.el.querySelector('b')!.textContent = f.label; setLetter(h, f.label); h.measuredDensity = -1; }
        if (h.glyph !== f.glyph) spawnSparks(h.target);
        h.quiet = f.quiet === true;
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
      const el = document.createElement('div'); el.className = 'orn-label'; const b = document.createElement('b'); b.dir = 'auto'; b.textContent = f.label; el.appendChild(b); anchor.appendChild(el);
      const lab = new CSS2DObject(anchor); lab.position.set(0, 0, 0); o.add(lab);
      // the first friends appear after the intro; a friend who arrives while the tree is open flies in from below (decision 16)
      const delay = first ? intro + 0.6 + i * 0.12 : 0;
      group.updateMatrixWorld();   // newcomers start low in front of the camera, whatever way the tree has turned
      const from = first ? null : group.worldToLocal(new THREE.Vector3(0, -0.6, 3));
      o.position.copy(from ?? target);
      const item: Hung = {
        key: f.key, label: f.label, o, orb, base, baseMat, el, anchor, from, t0: clock.elapsedTime + delay, landed: false, target, phase: Math.random() * 6.28,
        photo: null, hidden: false, rimFrac: 0, face, faceMat, avatarTex: null, avatarSeq: 0, letter: null, letterMat: null, letterTex: null,
        fullW: 0, fullH: 0, shortW: 0, shortH: 0, measuredDensity: -1, faceKind: '', glyph: f.glyph, quiet: f.quiet === true,
      };
      hung.set(f.key, item);
      applyAvatar(item, f, true);
      layoutDirty = true;
    });
    layoutGlass();
  };
  setFriends(friends, true);
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    void document.fonts.ready.then(() => { hung.forEach((h) => { h.measuredDensity = -1; }); layoutDirty = true; });
  }

  // the tree grows with its friends (idea 7): colour, brightness and width ease to the new stage; each level adds its own sparkle
  const TINTS = { plain: ['#ffffff', 0], silver: ['#cfe6ff', 0.2], gold: ['#ffc94d', 0.3], diamond: ['#8ff6ff', 0.4] } as const;
  let life = 1; let lifeTo = 1; let tintK = 0; let tintTo = 0; let grown = false;
  const tintColor = new THREE.Color(1, 1, 1);
  const setGrowth = (n: number | undefined): void => {
    lifeTo = n === undefined ? 1 : treeLife(n);
    const [hex, k] = TINTS[n === undefined ? 'plain' : levelOf(n)];
    tintColor.set(hex); tintTo = k;
    if (!grown) { grown = true; life = lifeTo; tintK = tintTo; }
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
  /** An empty "?" place gives way to a name tag, the ribbon or a button over it: two texts on one spot read as neither. */
  const hideCovered = (rects: readonly { x: number; y: number; w: number; h: number }[]): void => {
    for (const g of glass) {
      g.o.getWorldPosition(proj); proj.project(camera);
      const x = (proj.x * 0.5 + 0.5) * lastW; const y = (-proj.y * 0.5 + 0.5) * lastH; const r = 16; // half of .orn-place and a little air: the tree turns
      g.covered = rects.some((b) => x + r > b.x && x - r < b.x + b.w && y + r > b.y && y - r < b.y + b.h);
      if (g.covered) g.el.classList.add('hidden'); // now, not on the next frame
    }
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
    // the HUD buttons and the friends counter float over the tree: name tags keep clear of them
    const blocked = [...document.querySelectorAll('[data-tree-clear] > *')].map((e) => e.getBoundingClientRect()).map((r) => ({ x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height }));
    // and of the greeting and the title above the tree's band
    const top = opts.frame ? opts.frame.getBoundingClientRect().top - box.top : 0;
    if (top > 0) blocked.push({ x: 0, y: 0, w: lastW, h: top });
    // and of the panel under it
    const foot = opts.frame ? opts.frame.getBoundingClientRect().bottom - box.top : lastH;
    if (foot < lastH) blocked.push({ x: 0, y: foot, w: lastW, h: lastH - foot });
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
      if (h.quiet) { blocked.push({ x: px - ballR, y: py - ballR, w: ballR * 2, h: ballR * 2 }); continue; }
      measureLabel(h, density, maxW, charW, fallbackH);
      const rText = ballR.toFixed(2);
      if (h.anchor.dataset.r !== rText) h.anchor.dataset.r = rText;
      items.push({ h, x: px, y: py });
    }
    leadersSvg.replaceChildren();
    if (items.length === 0) { hideCovered([...blocked, ...(ribbonRect ? [ribbonRect] : [])]); return; }
    const shortened = new Set<string>();
    const makeBalls = (): BallLabel[] => items.map(({ h, x, y }) => {
      const short = shortened.has(h.key);
      return { id: h.key, x, y, w: short ? h.shortW : h.fullW, h: short ? h.shortH : h.fullH, r: ballR };
    });
    let balls = makeBalls();
    let placements = layoutLabels({ balls, ribbon: ribbonRect, blocked, frame });
    // when a tag cannot be placed without covering something (smallest style), or a long, already cut name would be sent away from its ball
    // (few friends: a button beside the tree is in the way), shorten it to the first 6 letters + "…" and try again (never hide it)
    for (let pass = 0; pass < 2; pass++) {
      let changed = false;
      for (const p of placements) {
        const it = items.find((i) => i.h.key === p.id);
        if (!it || shortened.has(p.id) || it.h.shortW >= it.h.fullW - 0.5) continue;
        if (density >= 40 ? p.conflict : density < 25 && p.leader && it.h.fullW >= maxW - 1) { shortened.add(p.id); changed = true; }
      }
      if (!changed) break;
      balls = makeBalls();
      placements = layoutLabels({ balls, ribbon: ribbonRect, blocked, frame });
    }
    hideCovered([...blocked, ...(ribbonRect ? [ribbonRect] : []), ...placements]);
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
  const camBase = new THREE.Vector3(); const camLook = new THREE.Vector3(0, 2.6, 0); const camLookIn = new THREE.Vector3(0, 3.2, 0); const camIn = new THREE.Vector3(); const camLookCur = new THREE.Vector3();
  const mats = [treeMat, garlandMat, burstMat, fxMat, ...extraMats];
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
    camBase.set(0, K.y + 0.45, dist); camLook.set(0, K.y, 0); camLookIn.set(0, K.y + 0.6, 0); camIn.copy(camLook).lerp(camBase, 0.75);
    camera.position.copy(camBase); camera.lookAt(camLook); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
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

  // --- Owner decision 33: the tier moment (fireworks, a dimmed sky, decoration arrival, camera dolly) ---
  interface FxBuf { parent: THREE.Object3D; pts: THREE.Points; geo: THREE.BufferGeometry; pos: Float32Array; col: Float32Array; alpha: Float32Array; size: Float32Array; n: number }
  const makeFx = (n: number, parent: THREE.Object3D = scene): FxBuf => {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), alpha = new Float32Array(n), size = new Float32Array(n);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    const pts = new THREE.Points(geo, fxMat); pts.frustumCulled = false; parent.add(pts);
    return { parent, pts, geo, pos, col, alpha, size, n };
  };
  const updFx = (b: FxBuf): void => {
    (b.geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (b.geo.getAttribute('aColor') as THREE.BufferAttribute).needsUpdate = true;
    (b.geo.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
    (b.geo.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
  };
  makeFx(1);   // a zero-size point compiles the fx shader on the first normal frame, so the moment does not hitch
  type FxKind = 'garland' | 'snow' | 'rays' | 'shimmer';
  interface Fx {
    kind: FxKind; buf: FxBuf; start: number; end: number;
    t0?: Float32Array; a?: Float32Array; b?: Float32Array; c?: Float32Array; d?: Float32Array;
    sprite?: THREE.Sprite; spriteMat?: THREE.SpriteMaterial; head?: number;
  }
  interface Firework {
    buf: FxBuf; n: number; trail: number; launch: number; rise: number; life: number;
    target: THREE.Vector3; start: THREE.Vector3; vel: Float32Array;
    flash: THREE.Sprite; flashMat: THREE.SpriteMaterial;
  }
  interface Celebration { tier: CelebrateTier; t0: number; fx: Fx[]; fireworks: Firework[] }
  let celebration: Celebration | null = null;
  let tagsHidden = false;
  let showTagsAfterLayout = false;
  let camMoving = false;
  let rayTex: THREE.CanvasTexture | null = null;
  const makeRayTex = (): THREE.CanvasTexture => {
    const S = 256; const c = document.createElement('canvas'); c.width = c.height = S;
    const x = c.getContext('2d')!; x.translate(S / 2, S / 2); x.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 20; i++) {
      const ang = (i / 20) * Math.PI * 2 + (i % 2 ? 0.11 : 0);
      const len = (i % 2 ? 0.5 : 0.86) * S * 0.47; const wid = i % 2 ? 1.1 : 1.9;
      const g = x.createLinearGradient(0, 0, Math.cos(ang) * len, Math.sin(ang) * len);
      g.addColorStop(0, 'rgba(255,236,190,0.6)'); g.addColorStop(0.35, 'rgba(255,210,120,0.45)'); g.addColorStop(1, 'rgba(253,187,65,0)');
      x.strokeStyle = g; x.lineWidth = wid; x.lineCap = 'round';
      x.beginPath(); x.moveTo(Math.cos(ang) * S * 0.11, Math.sin(ang) * S * 0.11); x.lineTo(Math.cos(ang) * len, Math.sin(ang) * len); x.stroke();
    }
    const rg = x.createRadialGradient(0, 0, 0, 0, 0, S * 0.11);
    rg.addColorStop(0, 'rgba(255,232,170,0.08)'); rg.addColorStop(0.5, 'rgba(255,196,90,0.04)'); rg.addColorStop(1, 'rgba(255,180,60,0)');
    x.fillStyle = rg; x.beginPath(); x.arc(0, 0, S * 0.11, 0, Math.PI * 2); x.fill();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  };
  const clearCelebration = (): void => {
    if (!celebration) return;
    for (const f of celebration.fx) {
      f.buf.parent.remove(f.buf.pts); f.buf.geo.dispose();
      if (f.sprite) { scene.remove(f.sprite); f.spriteMat?.dispose(); }
    }
    for (const f of celebration.fireworks) {
      f.buf.parent.remove(f.buf.pts); f.buf.geo.dispose();
      scene.remove(f.flash); f.flashMat.dispose();
    }
    celebration = null;
    dimEl.style.opacity = '0';
    snowMat.size = 0.09; snowMat.opacity = 0.8;
    if (!Q.reduced) { camera.position.copy(camBase); camera.lookAt(camLook); camera.updateMatrixWorld(); layoutDirty = true; }
  };
  const spawnGarland = (): void => {
    const n = Q.low ? 150 : 300;
    const buf = makeFx(n + 1, group);
    const delay = new Float32Array(n);
    const gold = col(C.gold), snowC = col(C.snow), mint = col(C.mint);
    for (let i = 0; i < n; i++) {
      const f = Math.pow((i + 0.5) / n, 0.92) * 0.97;
      const k = i % 3; const ang = f * Math.PI * 17 + (k * Math.PI * 2) / 3 + rnd(-0.05, 0.05);
      const r = radiusAt(f) * rnd(0.99, 1.1);
      buf.pos[i * 3] = Math.cos(ang) * r; buf.pos[i * 3 + 1] = f * H + 0.35; buf.pos[i * 3 + 2] = Math.sin(ang) * r;
      delay[i] = f * 1.15 + rnd(0, 0.06);
      const c = i % 5 === 0 ? snowC : i % 9 === 0 ? mint : gold;
      buf.col.set(c.toArray(), i * 3);
      buf.size[i] = rnd(0.26, 0.42) * (f > 0.86 ? 0.78 : 1);
    }
    buf.col.set(col('#fff3d0').toArray(), n * 3); buf.size[n] = 0.5;
    celebration!.fx.push({ kind: 'garland', buf, start: 0.02, end: 3.0, a: delay, head: n });
  };
  const spawnSnow = (): void => {
    const n = Q.low ? 120 : 260;
    const buf = makeFx(n);
    const base = new Float32Array(n * 3), speed = new Float32Array(n), delay = new Float32Array(n), life = new Float32Array(n), phase = new Float32Array(n);
    const snowC = col(C.snow), mint = col(C.mint);
    for (let i = 0; i < n; i++) {
      base[i * 3] = rnd(-2.3, 2.3); base[i * 3 + 1] = rnd(4.8, 8.8); base[i * 3 + 2] = rnd(-1.5, 1.8);
      speed[i] = rnd(2.2, 4.2); delay[i] = rnd(0, 0.35); life[i] = rnd(1.3, 2.2); phase[i] = Math.random() * 6.28;
      buf.col.set((i % 4 === 0 ? mint : snowC).toArray(), i * 3);
      buf.size[i] = rnd(0.09, 0.18);
    }
    celebration!.fx.push({ kind: 'snow', buf, start: 0.0, end: 2.8, t0: base, a: speed, b: delay, c: life, d: phase });
  };
  const spawnRays = (): void => {
    const n = Q.low ? 48 : 90;
    const buf = makeFx(n);
    const dirs = new Float32Array(n * 3), len = new Float32Array(n), delay = new Float32Array(n), dur = new Float32Array(n);
    const gold = col(C.gold), snowC = col(C.snow), white = col('#fff4d6');
    for (let i = 0; i < n; i++) {
      const ang = Math.random() * Math.PI * 2; const elev = rnd(-0.5, 0.6);
      dirs[i * 3] = Math.cos(ang) * Math.cos(elev); dirs[i * 3 + 1] = Math.sin(elev); dirs[i * 3 + 2] = Math.sin(ang) * Math.cos(elev) * 0.5;
      len[i] = rnd(1.3, 3.2); delay[i] = rnd(0, 0.25); dur[i] = rnd(0.45, 0.8);
      buf.col.set((i % 4 === 0 ? snowC : i % 3 === 0 ? white : gold).toArray(), i * 3);
      buf.size[i] = rnd(0.22, 0.36);
    }
    if (!rayTex) rayTex = makeRayTex();
    const spriteMat = new THREE.SpriteMaterial({ map: rayTex, color: col('#ffe0a0'), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    const sprite = new THREE.Sprite(spriteMat); sprite.position.copy(starCtl.anchor); sprite.visible = false; scene.add(sprite);
    celebration!.fx.push({ kind: 'rays', buf, start: 0.02, end: 2.6, t0: dirs, a: len, b: delay, c: dur, sprite, spriteMat });
  };
  const spawnShimmer = (): void => {
    const n = Q.low ? 240 : 440;
    const buf = makeFx(n, group);
    const f = new Float32Array(n), phase = new Float32Array(n);
    const gold = col(C.gold), snowC = col(C.snow), hot = col('#ffe08a');
    for (let i = 0; i < n; i++) {
      const fi = rnd(0.01, 0.98); f[i] = fi;
      const ang = Math.random() * Math.PI * 2; const r = radiusAt(fi) * rnd(0.9, 1.14);
      buf.pos[i * 3] = Math.cos(ang) * r; buf.pos[i * 3 + 1] = fi * H + 0.35; buf.pos[i * 3 + 2] = Math.sin(ang) * r;
      phase[i] = Math.random() * 6.28;
      buf.col.set((i % 6 === 0 ? snowC : i % 3 === 0 ? hot : gold).toArray(), i * 3);
      buf.size[i] = rnd(0.3, 0.55);
    }
    celebration!.fx.push({ kind: 'shimmer', buf, start: 0.45, end: 2.3, a: f, b: phase });
  };
  const addFirework = (i: number, pos: [number, number, number], launch: number): void => {
    const n = Q.low ? 140 : 150; const trail = Q.low ? 18 : 26;
    const buf = makeFx(n + trail + 1);
    const target = new THREE.Vector3(pos[0], pos[1], pos[2]);
    const start = new THREE.Vector3(pos[0] * 1.6, -1.0, 0.65);
    const vel = new Float32Array(n * 3);
    const white = col('#fff4d6'); const goldC = col(C.gold);
    const pals: THREE.Color[][] = [
      [goldC, col(C.snow), col('#ff6f9c')],
      [col('#35e8c0'), col(C.mint), goldC],
      [goldC, col('#ff6f9c'), col(C.snow)],
      [col('#35e8c0'), goldC, col('#ff6f9c')],
      [goldC, col('#ff6f9c'), col(C.snow)],
    ];
    const pal = pals[i % pals.length]!;
    for (let k = 0; k < n; k++) {
      const z = rnd(-1, 1); const a = Math.random() * Math.PI * 2; const rr = Math.sqrt(1 - z * z);
      const inner = k % 20 === 0;
      const speed = inner ? rnd(0.4, 0.8) : rnd(1.3, 1.85);
      vel[k * 3] = Math.cos(a) * rr * speed; vel[k * 3 + 1] = z * speed; vel[k * 3 + 2] = Math.sin(a) * rr * speed;
      const c = inner ? white : pal[k % 12 < 8 ? 0 : k % 12 < 10 ? 1 : 2]!;
      buf.col.set(c.toArray(), k * 3);
      buf.size[k] = inner ? rnd(0.2, 0.28) : rnd(0.17, 0.28);
    }
    for (let j = 0; j < trail; j++) {
      const idx = n + j;
      buf.col.set((j % 3 === 0 ? white : goldC).toArray(), idx * 3);
      buf.size[idx] = 0.09 + 0.18 * (1 - j / trail);
    }
    buf.col.set(white.toArray(), (n + trail) * 3); buf.size[n + trail] = 0.34;
    const flashMat = new THREE.SpriteMaterial({ map: haloTex, color: pal[0]!.clone().lerp(col('#ffffff'), 0.45), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    const flash = new THREE.Sprite(flashMat); flash.visible = false; scene.add(flash);
    celebration!.fireworks.push({ buf, n, trail, launch, rise: 0.46, life: rnd(1.7, 2.0), target, start, vel, flash, flashMat });
  };
  const celebrate = (tier: CelebrateTier): void => {
    if (Q.reduced) return;   // no camera move or fireworks under reduced motion; the card still appears
    clearCelebration();
    const t0 = clock.elapsedTime;
    const spots: [number, number, number][] = [[-0.92, 5.35, 0.45], [0.94, 5.15, 0.35], [-0.98, 4.45, 0.55], [0.98, 4.60, 0.5], [0.0, 5.55, 0.3]];
    const count = tier === 40 ? 5 : 4;
    celebration = { tier, t0, fx: [], fireworks: [] };
    for (let i = 0; i < count; i++) addFirework(i, spots[i]!, 0.10 + i * 0.28);
    if (tier === 5 || tier === 40) { (garlandMat.uniforms.uOpacity as { value: number }).value = 0.62; spawnGarland(); }
    if (tier === 15 || tier === 40) { snowShown = snowN; spawnSnow(); }
    if (tier === 25 || tier === 40) { rays = 0; spawnRays(); }
    if (tier === 40) spawnShimmer();
  };
  const frame = (now: number): void => {
    raf = requestAnimationFrame(frame);
    if (!visible || document.hidden) { clock.getDelta(); return; }
    const dt = Math.min(clock.getDelta(), 0.05); const t = clock.elapsedTime;
    guard(now);
    // tier moment: camera dollies 25% closer with a slight upward tilt (~1 s), holds, then eases back; reduced motion never moves it
    const cAge = celebration ? t - celebration.t0 : -1;
    let dolly = 0;
    if (celebration && !Q.reduced) {
      dolly = THREE.MathUtils.smoothstep(cAge, 0, 0.95) * (1 - THREE.MathUtils.smoothstep(cAge, 2.0, 2.75));
      camera.position.copy(camBase).lerp(camIn, dolly);
      camLookCur.copy(camLook).lerp(camLookIn, dolly);
      camera.lookAt(camLookCur); camera.updateMatrixWorld();
      if (dolly > 0.0005) layoutDirty = true;
    }
    const moving = dolly > 0.0005;
    if (moving) {
      if (!tagsHidden) { tagsHidden = true; leadersSvg.style.opacity = '0'; }   // name tags fade out while the camera moves
    } else if (camMoving) {
      layoutDirty = true; showTagsAfterLayout = true;   // recompute the tag layout at the base camera before fading them back in
    }
    camMoving = moving;
    // the sky dims softly behind the additive glow for ~2 s, so the new decoration and fireworks pop
    if (celebration) {
      const dim = THREE.MathUtils.smoothstep(cAge, 0, 0.35) * (1 - THREE.MathUtils.smoothstep(cAge, 1.8, 2.5));
      dimEl.style.opacity = dim.toFixed(3);
    } else dimEl.style.opacity = '0';
    mats.forEach((m) => { (m.uniforms.uTime as { value: number }).value = t; });
    if (!dragging) { yaw += vel * dt; vel *= Math.pow(0.04, dt); if (sways) yaw += (0.16 * Math.sin(t * 0.6) - yaw) * (1 - Math.pow(0.1, dt)); else if (now - idleSince > 1500) yaw += 0.2 * dt; }
    group.rotation.y = yaw;
    { const e = 1 - Math.pow(0.25, dt); life += (lifeTo - life) * e; tintK += (tintTo - tintK) * e; }
    [treeMat, garlandMat].forEach((m) => { const u = m.uniforms as { uLife: { value: number }; uTintK: { value: number }; uTint: { value: THREE.Color } }; u.uLife.value = life; u.uTintK.value = tintK; u.uTint.value.lerp(tintColor, 0.05); });
    const wide = 0.72 + 0.28 * life; group.scale.set(wide, 1, wide);   // slim at first; the height stays, the star and the ribbon sit on the tip
    // the star, its burst and the sky decorations light up as the last particles land
    const lit = intro > 0 ? THREE.MathUtils.smoothstep(t, intro * 0.85, intro * 1.1) : 1;
    const ease = 1 - Math.pow(0.02, dt);
    const rayCelebrate = celebration != null && (celebration.tier === 25 || celebration.tier === 40);
    rays += ((dress.starRays ? 1 : 0) - rays) * (rayCelebrate ? Math.min(1, ease * 2.5) : ease);
    const starRays = rays;
    burst.scale.setScalar(Math.max(lit * (1 + starRays * 0.5), 0.0001));
    burst.position.copy(starCtl.anchor);
    starCtl.update(t, dt, lit, starRays);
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
    const garlandTarget = celebration && (celebration.tier === 5 || celebration.tier === 40)
      ? 0.62 + (1.15 - 0.62) * THREE.MathUtils.smoothstep(cAge, 0.08, 1.3) : (dress.garland ? 1.15 : 0.62);
    const gOp = garlandMat.uniforms.uOpacity as { value: number }; gOp.value += (garlandTarget - gOp.value) * ease;
    snowShown += ((dress.snow ? snowN : Math.round(snowN * 0.45)) - snowShown) * ease;
    snowGeo.setDrawRange(0, Math.round(snowShown));
    // 15/40: the normal snow starts dense and settles back to its usual size/opacity
    const snowBoost = celebration && (celebration.tier === 15 || celebration.tier === 40) && cAge >= 0 ? 1 - THREE.MathUtils.smoothstep(cAge, 0.9, 2.5) : 0;
    snowMat.size = 0.09 * (1 + 0.35 * snowBoost); snowMat.opacity = 0.8 + 0.15 * snowBoost;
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
      h.o.scale.set(1 / wide, 1, 1 / wide);   // the slim tree must not squeeze the balls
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
      h.el.classList.toggle('hidden', !h.landed || h.quiet || tagsHidden);   // every name label stays visible (owner decision 32) except while the camera moves
    }
    for (const g of glass) { const on = lit > 0.95 && !g.covered && front(g.o); g.el.classList.toggle('hidden', !on); g.el.tabIndex = on && opts.onPlace ? 0 : -1; }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const sp = sparks[i]!; const age = t - sp.t0; const g = sp.pts.geometry; const u = g.userData as { v: Float32Array; at: THREE.Vector3 };
      const pos = g.getAttribute('position').array as Float32Array;
      for (let j = 0; j < pos.length; j += 3) { pos[j] = u.at.x + u.v[j]! * age; pos[j + 1] = u.at.y + u.v[j + 1]! * age - age * age * 0.6; pos[j + 2] = u.at.z + u.v[j + 2]! * age; }
      g.getAttribute('position').needsUpdate = true; (sp.pts.material as THREE.PointsMaterial).opacity = Math.max(0, 1 - age / 0.8);
      if (age > 0.8) { group.remove(sp.pts); g.dispose(); (sp.pts.material as THREE.Material).dispose(); sparks.splice(i, 1); }
    }
    if (ribbonEl) ribbonEl.classList.toggle('hidden', lit < 0.95);
    if (celebration) {
      for (let i = celebration.fireworks.length - 1; i >= 0; i--) {
        const fw = celebration.fireworks[i]!; const age = cAge - fw.launch;
        if (age < 0) { fw.buf.pts.visible = false; fw.flash.visible = false; continue; }
        const buf = fw.buf; buf.pts.visible = true;
        if (age < fw.rise) {
          const k = age / fw.rise; const e = 1 - Math.pow(1 - k, 2.2);
          const hi = fw.n + fw.trail;
          buf.pos[hi * 3] = fw.start.x + (fw.target.x - fw.start.x) * e;
          buf.pos[hi * 3 + 1] = fw.start.y + (fw.target.y - fw.start.y) * e;
          buf.pos[hi * 3 + 2] = fw.start.z + (fw.target.z - fw.start.z) * e;
          buf.alpha[hi] = Math.min(1, k * 8);
          for (let j = 0; j < fw.trail; j++) {
            const kj = Math.max(0, k - (j + 1) * 0.028); const ej = 1 - Math.pow(1 - kj, 2.2);
            const idx = fw.n + j;
            buf.pos[idx * 3] = fw.start.x + (fw.target.x - fw.start.x) * ej + Math.sin(kj * 26 + j * 1.7) * 0.035 * (1 - kj);
            buf.pos[idx * 3 + 1] = fw.start.y + (fw.target.y - fw.start.y) * ej;
            buf.pos[idx * 3 + 2] = fw.start.z + (fw.target.z - fw.start.z) * ej;
            buf.alpha[idx] = Math.pow(1 - j / fw.trail, 0.6) * 0.95 * Math.min(1, k * 6);
          }
          for (let k2 = 0; k2 < fw.n; k2++) buf.alpha[k2] = 0;
          fw.flash.visible = false;
        } else {
          const b = age - fw.rise; const u = b / fw.life;
          if (u >= 1) {
            buf.parent.remove(buf.pts); buf.geo.dispose(); scene.remove(fw.flash); fw.flashMat.dispose();
            celebration.fireworks.splice(i, 1); continue;
          }
          for (let j = 0; j <= fw.trail; j++) buf.alpha[fw.n + j] = 0;
          const decay = (1 - Math.exp(-1.6 * b)) / 1.6; const drop = 0.45 * b * b;
          for (let k2 = 0; k2 < fw.n; k2++) {
            const j = k2 * 3;
            buf.pos[j] = fw.target.x + fw.vel[j]! * decay;
            buf.pos[j + 1] = fw.target.y + fw.vel[j + 1]! * decay - drop;
            buf.pos[j + 2] = fw.target.z + fw.vel[j + 2]! * decay;
            buf.alpha[k2] = Math.pow(1 - u, 0.7) * (0.72 + 0.28 * Math.sin(t * 24 + k2 * 1.7)) * Math.min(1, b / 0.05);
          }
          const fk = b / 0.42;
          if (fk < 1) {
            fw.flash.visible = true; fw.flash.position.copy(fw.target);
            fw.flash.scale.setScalar(0.3 + 0.45 * (1 - Math.pow(1 - fk, 3)));
            fw.flashMat.opacity = Math.pow(1 - fk, 2) * 0.26;
          } else fw.flash.visible = false;
        }
        updFx(buf);
      }
      for (let i = celebration.fx.length - 1; i >= 0; i--) {
        const f = celebration.fx[i]!; const a = cAge - f.start;
        if (a < 0) { f.buf.pts.visible = false; if (f.sprite) f.sprite.visible = false; continue; }
        if (cAge > f.end) {
          f.buf.parent.remove(f.buf.pts); f.buf.geo.dispose();
          if (f.sprite) { scene.remove(f.sprite); f.spriteMat?.dispose(); }
          celebration.fx.splice(i, 1); continue;
        }
        const buf = f.buf; buf.pts.visible = true;
        if (f.kind === 'garland') {
          const delay = f.a!; const fade = 1 - THREE.MathUtils.smoothstep(cAge, 2.4, 3.0);
          for (let k = 0; k < buf.n - 1; k++) {
            const tt = a - delay[k]!;
            buf.alpha[k] = tt < 0 ? 0 : Math.min(1, tt / 0.12) * (0.62 + 0.4 * (1 - Math.min(tt / 0.5, 1))) * fade;
          }
          const p = Math.min(Math.max((cAge - 0.02) / 1.15, 0), 1); const hf = p * 0.97;
          const ha = hf * Math.PI * 17; const hr = radiusAt(hf) * 1.1; const hi = f.head!;
          buf.pos[hi * 3] = Math.cos(ha) * hr; buf.pos[hi * 3 + 1] = hf * H + 0.35; buf.pos[hi * 3 + 2] = Math.sin(ha) * hr;
          buf.alpha[hi] = Math.min(1, p * 12) * (1 - THREE.MathUtils.smoothstep(p, 0.94, 1));
        } else if (f.kind === 'snow') {
          const base = f.t0!, speed = f.a!, delay = f.b!, life = f.c!, phase = f.d!;
          for (let k = 0; k < buf.n; k++) {
            const u = a - delay[k]!;
            if (u < 0) { buf.alpha[k] = 0; continue; }
            const l = life[k]!;
            buf.alpha[k] = Math.min(u / 0.18, 1) * (1 - THREE.MathUtils.smoothstep(u, l * 0.55, l)) * 0.8;
            buf.pos[k * 3] = base[k * 3]! + Math.sin(u * 1.6 + phase[k]!) * 0.35 * Math.min(u, 1);
            buf.pos[k * 3 + 1] = base[k * 3 + 1]! - speed[k]! * u;
            buf.pos[k * 3 + 2] = base[k * 3 + 2]!;
          }
        } else if (f.kind === 'rays') {
          const dirs = f.t0!, len = f.a!, delay = f.b!, dur = f.c!; const anchor = starCtl.anchor;
          const fl = THREE.MathUtils.smoothstep(cAge, 0.05, 0.45) * (1 - THREE.MathUtils.smoothstep(cAge, 1.3, 2.3));
          if (f.sprite && f.spriteMat) {
            f.sprite.visible = fl > 0.001;
            f.sprite.scale.setScalar(1.7 + 2.0 * fl);
            f.spriteMat.opacity = fl * 0.34 * (0.88 + 0.12 * Math.sin(t * 9));
            f.spriteMat.rotation = t * 0.07;
          }
          for (let k = 0; k < buf.n; k++) {
            const u = (a - delay[k]!) / dur[k]!;
            if (u < 0 || u > 1) { buf.alpha[k] = 0; continue; }
            const r = 0.18 + (len[k]! - 0.18) * (1 - Math.pow(1 - u, 2));
            buf.pos[k * 3] = anchor.x + dirs[k * 3]! * r;
            buf.pos[k * 3 + 1] = anchor.y + dirs[k * 3 + 1]! * r;
            buf.pos[k * 3 + 2] = anchor.z + dirs[k * 3 + 2]! * r;
            buf.alpha[k] = Math.pow(Math.sin(u * Math.PI), 0.8) * 0.95;
          }
        } else {
          const fs = f.a!, phase = f.b!; const sweep = (cAge - 0.45) / 1.4;
          for (let k = 0; k < buf.n; k++) {
            if (sweep < -0.1 || sweep > 1.15) { buf.alpha[k] = 0; continue; }
            const d = fs[k]! - sweep;
            const band = d > 0 ? Math.exp(-Math.pow(d / 0.05, 2)) : Math.exp(-Math.pow(d / 0.12, 2));
            buf.alpha[k] = band * (0.72 + 0.28 * Math.sin(t * 16 + phase[k]!));
          }
        }
        updFx(buf);
      }
      if (cAge > 3.2 && celebration.fx.length === 0 && celebration.fireworks.length === 0) celebration = null;
    }
    if (day) { if (++dayTick % 30 === 0) dayify(); renderer.render(scene, camera); } else composer.render();
    labels.render(scene, camera);
    const nowMs = performance.now();
    // labels are positioned instantly (no CSS transition on their offset), so while the tree turns the layout follows the balls closely
    if (layoutDirty || nowMs - lastLayoutAt > 250 || Math.abs(yaw - lastLayoutYaw) > 0.003) computeLayout();
    if (showTagsAfterLayout) { showTagsAfterLayout = false; tagsHidden = false; leadersSvg.style.opacity = '1'; }
  };
  raf = requestAnimationFrame(frame);
  const io = new IntersectionObserver(([e]) => { visible = e?.isIntersecting ?? true; }); io.observe(container);

  return {
    setFriends: (list) => setFriends(list),
    setRibbon,
    setPlaceLabel,
    celebrate,
    setGrowth,
    skipIntro() { intro = 0; [treeMat, garlandMat].forEach((m) => { (m.uniforms.uIntro as { value: number }).value = 0; }); hung.forEach((h) => { h.t0 = Math.min(h.t0, clock.elapsedTime); }); },
    dispose() {
      cancelAnimationFrame(raf); ro.disconnect(); io.disconnect();
      clearCelebration();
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
      orbTex.dispose(); glowTex.dispose(); goldTex.dispose(); sparkTex.dispose(); haloTex.dispose(); fxMat.dispose(); rayTex?.dispose();
      dimEl.remove();
      composer.dispose(); renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove(); labels.domElement.remove();
    },
  };
}
