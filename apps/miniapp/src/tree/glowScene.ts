// The glowing particle tree (owner decision 2026-12-19: the landing hero's tree is the Mini App tree). Same scene as apps/landing/src/glow-scene.ts,
// plus: a background colour option, and an intro in which the particles fly in and build the tree from the bottom up before the star lights.
// Loaded lazily by Tree.tsx only when WebGL2 works and the person has not asked for less motion.
import * as THREE from 'three';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

const C = { bg: '#012727', teal: '#157670', tealGlow: '#2fc4b4', snow: '#dbf2f3', mint: '#b7e4e4', gold: '#fdbb41' } as const;
const col = (h: string): THREE.Color => new THREE.Color(h);
const H = 4.2;          // tree height
const R0 = 1.75;        // base radius
const TIERS = 3;
const rnd = (a: number, b: number): number => a + Math.random() * (b - a);
const timers: number[] = [];   // pending bauble timers of the running scene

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

function treeDots(count: number): Dot[] {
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
  return items;
}

function ornamentSlots(n: number): THREE.Vector3[] {
  return Array.from({ length: n }, (_, i) => {
    const f = 0.1 + ((i * 0.381966) % 1) * 0.72; const a = i * 2.399963; const r = radiusAt(f) * 1.02 + 0.05;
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

export interface GlowScene { addOrnament(label: string): boolean; skipIntro(): void; dispose(): void }
export interface GlowOptions {
  /** Clear colour. Black with CSS `mix-blend-mode: screen` lets a CSS sky show through (the glow is additive). */
  bg?: string;
  /** Intro length in seconds (0 = the tree is there at once). The first baubles hang after it. */
  intro?: number;
  /** The tree is fitted into this element's band of the canvas (default: the whole canvas). */
  frame?: HTMLElement | null;
}

/** Draws the tree into `container` (it must have a size). `names` are the labels of the first baubles. Throws when WebGL cannot start: the caller keeps the flat tree. */
export function createGlowScene(container: HTMLElement, names: string[] = [], opts: GlowOptions = {}): GlowScene {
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
  const dots = treeDots(Q.low ? 3600 : 7500);
  group.add(new THREE.Points(pointsGeometry(intro > 0 ? dots.map(flyIn) : dots), treeMat));
  (treeMat.uniforms.uIntro as { value: number }).value = intro;

  const slots = ornamentSlots(21);
  const palette = [col(C.gold), col(C.snow), col(C.mint), col(C.gold)];
  const orbMat = glowMaterial(0.9, 1, Q.pixelRatio);
  const orbs = new THREE.Points(pointsGeometry(slots.map((p, i) => ({ pos: p.toArray(), color: palette[i % 4]!.clone(), scale: rnd(0.9, 1.25), birth: 1e9, speed: rnd(1.4, 2.4) }))), orbMat);
  group.add(orbs);
  const orbBirth = orbs.geometry.getAttribute('aBirth') as THREE.BufferAttribute;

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
  const holders: { o: THREE.Object3D; el: HTMLElement; t0: number }[] = [];
  const addOrnament = (label: string): boolean => {
    const i = holders.length;
    if (i >= slots.length) return false;
    orbBirth.setX(i, clock.elapsedTime); orbBirth.needsUpdate = true;
    const o = new THREE.Object3D(); o.position.copy(slots[i]!); group.add(o);
    const el = document.createElement('div'); el.className = 'orn-label'; el.textContent = label;
    const lab = new CSS2DObject(el); lab.position.set(0, 0.32, 0); o.add(lab);
    holders.push({ o, el, t0: performance.now() });
    return true;
  };
  names.forEach((n, i) => { timers.push(window.setTimeout(() => addOrnament(n), intro * 1000 + 700 + i * 450)); });

  let yaw = 0.3; let vel = 0; let dragging = false; let lastX = 0; let idleSince = performance.now();
  const el = renderer.domElement;
  el.addEventListener('pointerdown', (e) => { dragging = true; lastX = e.clientX; vel = 0; el.setPointerCapture(e.pointerId); });
  el.addEventListener('pointermove', (e) => { if (!dragging) return; const dx = e.clientX - lastX; lastX = e.clientX; yaw += dx * 0.009; vel = dx * 0.009 * 60; idleSince = performance.now(); });
  const end = (): void => { dragging = false; idleSince = performance.now(); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);

  const fov0 = camera.fov;
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(fov0 / 2));
  const mats = [treeMat, orbMat, burstMat];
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
    star.scale.setScalar(Math.max(lit * (1 + (1 - lit) * 0.6), 0.0001)); burst.scale.setScalar(Math.max(lit, 0.0001)); starHalo.material.opacity = 0.6 * lit;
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
    for (const h of holders) {
      h.el.style.setProperty('--s', String(Math.min((now - h.t0) / 600, 1)));
      h.o.getWorldPosition(tmp); tmp.y = 0;
      h.el.classList.toggle('hidden', !(tmp.normalize().dot(camDir) < -0.1));
    }
    composer.render(); labels.render(scene, camera);
  };
  raf = requestAnimationFrame(frame);
  const io = new IntersectionObserver(([e]) => { visible = e?.isIntersecting ?? true; }); io.observe(container);

  return {
    addOrnament,
    skipIntro() { intro = 0; (treeMat.uniforms.uIntro as { value: number }).value = 0; },
    dispose() {
      timers.forEach(clearTimeout); cancelAnimationFrame(raf); ro.disconnect(); io.disconnect();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (mat) (Array.isArray(mat) ? mat : [mat]).forEach((x) => x.dispose());
      });
      composer.dispose(); renderer.dispose(); renderer.domElement.remove(); labels.domElement.remove();
    },
  };
}
