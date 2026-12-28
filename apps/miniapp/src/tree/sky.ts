// The star on the tree top and the sky behind it (owner decision 29: defaults are the particle star and the aurora sky;
// the other styles stay in the code as options for a later premium choice, not exposed in any UI yet).
// Each style builds its own objects and returns an update/resize/dispose controller so glowScene.ts stays readable.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  C, H, col, glowMaterial, pointsGeometry, starShape, crescentShape, disposeTree,
  type Dot, type Quality,
} from './sceneKit.ts';
export { crescentShape } from './sceneKit.ts';

export type StarStyle = 'particles' | 'classic' | 'crystal' | 'beacon' | 'neon' | 'snowflake' | 'crescent';
export type SkyStyle = 'aurora' | 'moon' | 'realistic' | 'thin' | 'backlight' | 'none' | AuroraTint;
/** Idea 50: the aurora in the tree levels' colours, opened by friends (silver 3, gold 10, diamond 25). */
export type AuroraTint = 'silver' | 'gold' | 'diamond';
export interface SkyOptions { star?: StarStyle; sky?: SkyStyle }
export interface ResolvedSky { star: StarStyle; sky: SkyStyle }

/** Defaults are the owner's choice (owner decision 29): particle star, aurora sky. Accepts GlowOptions' `{ sky: {...} }` or a flat `{ star, sky }`. */
export function resolveSky(opts?: { sky?: SkyOptions | SkyStyle; star?: StarStyle }): ResolvedSky {
  const s = opts?.sky;
  const nested = typeof s === 'object' ? s : undefined;
  return { star: nested?.star ?? opts?.star ?? 'particles', sky: (typeof s === 'string' ? s : nested?.sky) ?? 'aurora' };
}

// ---------------------------------------------------------------------------------------------------------------
// Pure helpers (unit-tested in sky.test.ts).

/** Outer radius of the particle star: the classic star's 0.4 at rest scale, so both read the same size. */
export const PARTICLE_STAR_R = 0.4;
export function starPolygon(R: number): [number, number][] {
  const inner = R * 0.47;
  return Array.from({ length: 10 }, (_, i) => {
    const a = Math.PI / 2 + (i * Math.PI) / 5; const r = i % 2 === 0 ? R : inner;
    return [Math.cos(a) * r, Math.sin(a) * r] as [number, number];
  });
}
export function pointInPolygon(poly: readonly (readonly [number, number])[], px: number, py: number): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!, b = poly[j]!;
    if ((a[1] > py) !== (b[1] > py) && px < ((b[0] - a[0]) * (py - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
}
/** The particle star's points: a filled 5-point star, its edge, and a few twinkling white points. */
export function particleStarDots(R = PARTICLE_STAR_R, low = false, rand: () => number = Math.random): Dot[] {
  const poly = starPolygon(R);
  const gold = [col('#ffb52e'), col('#ffd166'), col('#ffc94a')];
  const white = col('#fff8e6');
  const items: Dot[] = [];
  const nIn = low ? 130 : 200;
  let guard = 0;
  while (items.length < nIn && guard++ < nIn * 60) {
    const x = rand() * 2 * R - R, y = rand() * 2 * R - R;
    if (!pointInPolygon(poly, x, y)) continue;
    items.push({ pos: [x, y, rand() * 0.08 - 0.04], color: gold[Math.floor(rand() * gold.length)]!.clone(), scale: 0.55 + rand() * 0.5 });
  }
  const nEdge = low ? 60 : 90;
  for (let k = 0; k < nEdge; k++) {
    const i = k % 10; const a = poly[i]!, b = poly[(i + 1) % 10]!; const f = rand();
    const c = rand() < 0.35 ? white.clone() : gold[0]!.clone().lerp(gold[1]!, rand());
    items.push({ pos: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, rand() * 0.06 - 0.03], color: c, scale: 0.5 + rand() * 0.45 });
  }
  for (let k = 0; k < 24; k++) {
    const x = rand() * 2 * R * 0.8 - R * 0.8, y = rand() * 2 * R * 0.8 - R * 0.8; if (!pointInPolygon(poly, x, y)) continue;
    items.push({ pos: [x, y, rand() * 0.04 - 0.02], color: white.clone(), scale: 0.9 + rand() * 0.6, speed: 2.5 + rand() * 5 });
  }
  return items;
}

export const AURORA_BANDS: readonly { a: string; b: string }[] = [
  { a: '#2ee6a8', b: '#7a6cff' }, { a: '#34d9c4', b: '#9b6cff' }, { a: '#49f0a0', b: '#5f7dff' },
];
/** The band colours of each aurora sky; the level skies follow the tree's own level tints (glowScene TINTS). */
export const AURORA_PALETTES: Readonly<Record<'aurora' | AuroraTint, readonly { a: string; b: string }[]>> = {
  aurora: AURORA_BANDS,
  silver: [{ a: '#e4f1ff', b: '#8fb4ff' }, { a: '#cfe6ff', b: '#a9a3ff' }, { a: '#f2f8ff', b: '#7fa6e8' }],
  gold: [{ a: '#ffd36b', b: '#ff8a3d' }, { a: '#ffe08f', b: '#ff6f61' }, { a: '#ffc94d', b: '#e8a23a' }],
  diamond: [{ a: '#8ff6ff', b: '#c58bff' }, { a: '#b6fbff', b: '#7a8cff' }, { a: '#7ef0ff', b: '#ff9be8' }],
};
export interface AuroraBand { a: string; b: string; phase: number; speed: number; x: number; y: number; z: number; scaleX: number; scaleY: number; rotation: number }
/** Aurora bands; low quality uses two cheaper bands. */
export function auroraBandDefs(low: boolean, palette: 'aurora' | AuroraTint = 'aurora'): AuroraBand[] {
  const all = AURORA_PALETTES[palette];
  const pairs = low ? all.slice(0, 2) : all;
  const n = pairs.length;
  const rots = [-0.14, 0.09, -0.03];
  return pairs.map((p, i) => ({
    a: p.a, b: p.b, phase: i * 2.1, speed: 0.22 + i * 0.06,
    x: (i - (n - 1) / 2) * 0.8, y: 6.2 + i * 0.3, z: -6 - i * 0.8,
    scaleX: 10.5 - i * 1.2, scaleY: 1.9 + i * 0.2, rotation: rots[i] ?? 0,
  }));
}

export function starfieldDots(count: number, rand: () => number = Math.random): Dot[] {
  const out: Dot[] = [];
  const tints = [col('#dfeeff'), col('#ffffff'), col('#ffe9c4'), col('#bfe9ff')];
  for (let i = 0; i < count; i++) {
    const c = tints[Math.floor(rand() * tints.length)]!.clone().multiplyScalar(0.75 + rand() * 0.35);
    out.push({ pos: [-5.5 + rand() * 11, 2.8 + rand() * 5.4, -5.5 + rand() * 4], color: c, scale: 0.35 + rand() * 0.75, speed: 0.8 + rand() * 2 });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Canvas textures for the sky styles.

function canvasTexture(w: number, h: number, draw: (x: CanvasRenderingContext2D, w: number, h: number) => void, srgb = true): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d')!; draw(x, w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const hash1 = (i: number): number => { const v = Math.sin(i * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };

/** A soft 4-point glitter star. */
function starTexture(): THREE.CanvasTexture {
  return canvasTexture(64, 64, (x) => {
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.16, 'rgba(255,255,255,0.9)');
    g.addColorStop(0.4, 'rgba(255,255,255,0.22)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    const line = (horiz: boolean): void => {
      const lg = horiz ? x.createLinearGradient(0, 0, 64, 0) : x.createLinearGradient(0, 0, 0, 64);
      lg.addColorStop(0, 'rgba(255,255,255,0)'); lg.addColorStop(0.5, 'rgba(255,255,255,0.95)'); lg.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = lg;
      if (horiz) x.fillRect(0, 30.5, 64, 3); else x.fillRect(30.5, 0, 3, 64);
    };
    line(true); line(false);
  });
}

/** Thin light spike: bright in the centre, fading along its length (u) and sharply across (v). */
function streakTexture(): THREE.CanvasTexture {
  const S = 128; const c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d')!; const img = x.createImageData(S, S); const d = img.data;
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const u = (i + 0.5) / S; const v = (j + 0.5) / S;
    const along = Math.abs(u - 0.5) * 2; const cross = Math.abs(v - 0.5) * 2;
    const soft = Math.pow(Math.max(0, 1 - along), 2.4) * Math.exp(-cross * cross * 26);
    const core = Math.pow(Math.max(0, 1 - along), 6) * Math.exp(-cross * cross * 160);
    const k = (j * S + i) * 4; d[k] = 255; d[k + 1] = 250; d[k + 2] = 238; d[k + 3] = Math.min(255, (soft * 0.85 + core) * 255);
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/** Shooting-star tail: bright at the head end (u = 1), fading to the tail (u = 0). */
function tailTexture(): THREE.CanvasTexture {
  const W = 128, Hh = 32; const c = document.createElement('canvas'); c.width = W; c.height = Hh;
  const x = c.getContext('2d')!; const img = x.createImageData(W, Hh); const d = img.data;
  for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) {
    const u = (i + 0.5) / W; const cross = ((j + 0.5) / Hh - 0.5) * 2;
    const a = Math.pow(u, 1.7) * Math.exp(-cross * cross * 20);
    const k = (j * W + i) * 4; d[k] = 255; d[k + 1] = 248; d[k + 2] = 230; d[k + 3] = Math.min(255, a * 255);
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/** Full moon: soft grey-cream disc with maria and craters, lit from the upper left. */
function moonTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 256, (x, S) => {
    const cx = S / 2, cy = S / 2, R = S / 2 - 3;
    x.save();
    x.beginPath(); x.arc(cx, cy, R, 0, Math.PI * 2); x.clip();
    const base = x.createRadialGradient(cx - R * 0.35, cy - R * 0.35, R * 0.08, cx, cy, R * 1.06);
    base.addColorStop(0, '#f8f2e4'); base.addColorStop(0.42, '#ddd5c5'); base.addColorStop(0.78, '#a8a196'); base.addColorStop(1, '#6e6a64');
    x.fillStyle = base; x.fillRect(0, 0, S, S);
    const maria: [number, number, number, number][] = [
      [-0.3, -0.16, 0.3, 0.22], [0.1, -0.32, 0.26, 0.17], [0.24, 0.08, 0.22, 0.26],
      [-0.14, 0.28, 0.2, 0.15], [-0.44, 0.18, 0.15, 0.18], [0.36, -0.12, 0.13, 0.11],
    ];
    for (const [mx, my, rx, ry] of maria) {
      const px = cx + mx * R, py = cy + my * R, rr = Math.max(rx, ry) * R;
      const mg = x.createRadialGradient(px, py, 0, px, py, rr);
      mg.addColorStop(0, 'rgba(52,58,74,0.72)'); mg.addColorStop(0.55, 'rgba(64,70,86,0.42)'); mg.addColorStop(1, 'rgba(64,70,86,0)');
      x.save(); x.translate(px, py); x.scale(rx / ry, 1); x.translate(-px, -py);
      x.fillStyle = mg; x.beginPath(); x.arc(px, py, rr, 0, Math.PI * 2); x.fill(); x.restore();
    }
    for (let i = 0; i < 30; i++) {
      const a = hash1(i) * Math.PI * 2; const d = Math.sqrt(hash1(i + 40)) * R * 0.86;
      const px = cx + Math.cos(a) * d, py = cy + Math.sin(a) * d; const r = 2 + hash1(i + 80) * 7;
      const cg = x.createRadialGradient(px + r * 0.25, py + r * 0.25, 0, px, py, r);
      cg.addColorStop(0, 'rgba(40,44,58,0.62)'); cg.addColorStop(0.62, 'rgba(66,72,88,0.3)'); cg.addColorStop(1, 'rgba(255,252,242,0)');
      x.fillStyle = cg; x.beginPath(); x.arc(px, py, r, 0, Math.PI * 2); x.fill();
      x.strokeStyle = 'rgba(255,250,236,0.5)'; x.lineWidth = 1.4;
      x.beginPath(); x.arc(px, py, r, 0, Math.PI * 2); x.stroke();
      x.strokeStyle = 'rgba(255,255,250,0.72)'; x.lineWidth = 1.2;
      x.beginPath(); x.arc(px, py, r, Math.PI * 0.95, Math.PI * 1.55); x.stroke();
    }
    const limb = x.createRadialGradient(cx, cy, R * 0.45, cx, cy, R);
    limb.addColorStop(0, 'rgba(8,12,18,0)'); limb.addColorStop(1, 'rgba(8,12,18,0.55)');
    x.fillStyle = limb; x.fillRect(0, 0, S, S);
    x.restore();
    x.globalCompositeOperation = 'destination-in';
    const mask = x.createRadialGradient(cx, cy, 0, cx, cy, R + 1);
    mask.addColorStop(0, 'rgba(0,0,0,1)'); mask.addColorStop(0.96, 'rgba(0,0,0,1)'); mask.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = mask; x.beginPath(); x.arc(cx, cy, R + 1, 0, Math.PI * 2); x.fill();
    x.globalCompositeOperation = 'source-over';
  });
}

/** A translucent cloud wisp: soft overlapping blobs in a wavy band. */
function wispTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 128, (x, W, Hh) => {
    for (let i = 0; i < 30; i++) {
      const u = i / 29; const px = 18 + u * (W - 36) + Math.sin(i * 1.7) * 7;
      const py = Hh / 2 + Math.sin(u * Math.PI * 2 + 0.6) * 13 + Math.cos(i * 2.3) * 5;
      const r = 16 + ((i * 37) % 24);
      const g = x.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, 'rgba(255,255,255,0.16)'); g.addColorStop(0.5, 'rgba(232,244,255,0.07)'); g.addColorStop(1, 'rgba(232,244,255,0)');
      x.fillStyle = g; x.fillRect(0, 0, W, Hh);
    }
    x.globalCompositeOperation = 'destination-in';
    const fg = x.createRadialGradient(W / 2, Hh / 2, 8, W / 2, Hh / 2, W / 2);
    fg.addColorStop(0, 'rgba(0,0,0,1)'); fg.addColorStop(0.65, 'rgba(0,0,0,0.8)'); fg.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = fg; x.fillRect(0, 0, W, Hh);
  });
}

/** A single crisp thin silver crescent: outer circle minus an offset inner circle, ~1.5 px edge feather. */
function crescentTexture(): THREE.CanvasTexture {
  const S = 256; const c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d')!; const img = x.createImageData(S, S); const d = img.data;
  const cx = S / 2, cy = S / 2, R = 88;
  const ix = cx + 24, iy = cy - 14, r = 102;
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const px = i + 0.5, py = j + 0.5;
    const dOut = Math.hypot(px - cx, py - cy);
    const dIn = Math.hypot(px - ix, py - iy);
    const sd = Math.min(R - dOut, dIn - r);
    const t = Math.max(0, Math.min(1, sd / 1.5)); const a = t * t * (3 - 2 * t);
    const k = (j * S + i) * 4; d[k] = 223; d[k + 1] = 232; d[k + 2] = 238; d[k + 3] = Math.round(a * 255);
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/** Backlight moon: a very soft large radial glow (cream centre, teal edge) with a faint thin rim ring, zero at the border. */
function backlightTexture(): THREE.CanvasTexture {
  const S = 256; const c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d')!; const img = x.createImageData(S, S); const d = img.data;
  const cx = S / 2, cy = S / 2, R = S / 2;
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const r = Math.hypot(i + 0.5 - cx, j + 0.5 - cy) / R;
    const glow = r < 1 ? Math.pow(1 - r, 2.6) * 0.2 : 0;
    const ring = r < 1 ? Math.exp(-Math.pow((r - 0.86) / 0.02, 2)) * 0.15 * (1 - Math.max(0, (r - 0.86) / 0.14)) : 0;
    const a = Math.min(1, glow + ring);
    const m = Math.max(0, Math.min(1, (r - 0.1) / 0.8));
    const k = (j * S + i) * 4;
    d[k] = Math.round(255 + (150 - 255) * m); d[k + 1] = Math.round(242 + (220 - 242) * m); d[k + 2] = Math.round(214 + (210 - 214) * m);
    d[k + 3] = Math.round(a * 255);
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ---------------------------------------------------------------------------------------------------------------
// Builders.

export interface SkyCtx {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  haloTex: THREE.Texture;
  Q: Quality;
  burst: THREE.Points;
  /** Registers a glow shader material so the scene updates its uTime/uPixel. */
  registerMat: (m: THREE.ShaderMaterial) => void;
}
export interface StarCtl {
  /** World anchor of the star (the burst sits here). */
  readonly anchor: THREE.Vector3;
  update(t: number, dt: number, lit: number, rays: number): void;
  dispose(): void;
}
export interface SkyCtl {
  update(t: number, dt: number, lit: number): void;
  resize(w: number, h: number): void;
  dispose(): void;
}

function skySprite(map: THREE.Texture, color: THREE.ColorRepresentation, opacity: number, depthTest = true): THREE.Sprite {
  return new THREE.Sprite(new THREE.SpriteMaterial({ map, color, transparent: true, opacity, depthWrite: false, depthTest, blending: THREE.AdditiveBlending }));
}

export function buildStar(style: StarStyle, ctx: SkyCtx): StarCtl {
  const { scene, haloTex, camera, Q, burst, registerMat } = ctx;
  const pos = new THREE.Vector3(0, H + 0.62, 0);

  if (style === 'classic') {
    const star = new THREE.Mesh(
      new THREE.ExtrudeGeometry(starShape(0.4), { depth: 0.12, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.035, bevelSegments: 2 }),
      new THREE.MeshBasicMaterial({ color: col(C.gold).multiplyScalar(0.95) }),
    );
    star.geometry.translate(0, 0, -0.06); star.position.copy(pos); scene.add(star);
    const halo = skySprite(haloTex, C.gold, 0.6);
    halo.scale.setScalar(2.6); scene.add(halo);
    return {
      anchor: pos,
      update(t, _dt, lit, rays) {
        star.scale.setScalar(Math.max(lit * (1 + (1 - lit) * 0.6), 0.0001));
        star.rotation.y = Math.sin(t * 0.9) * 0.5 + (1 - lit) * 6; star.position.y = pos.y + Math.sin(t * 1.6) * 0.03;
        burst.position.copy(star.position);
        halo.position.copy(star.position);
        halo.scale.setScalar(2.6 + rays * 1.4); halo.material.opacity = (0.6 + rays * 0.25) * lit;
      },
      dispose() { scene.remove(star, halo); disposeTree(star); disposeTree(halo); },
    };
  }

  if (style === 'crescent') {
    // Golden crescent topper (outer disc minus an offset inner disc, horns at the upper right) with a small star in the bite.
    const g = new THREE.Group(); g.position.copy(pos); scene.add(g);
    const ring = crescentShape(0.4, 0.33, 0.17, 0.07);
    const extrude = { depth: 0.12, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.035, bevelSegments: 2 };
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xf0b43c, metalness: 0.55, roughness: 0.32, flatShading: true, emissive: 0x8a5200, emissiveIntensity: 0.35 });
    const crescentGeo = new THREE.ExtrudeGeometry(ring, extrude);
    crescentGeo.translate(0, 0, -0.06);
    g.add(new THREE.Mesh(crescentGeo, goldMat));
    const starR = 0.12;
    const starGeo = new THREE.ExtrudeGeometry(starShape(starR), { ...extrude, depth: 0.09 });
    starGeo.translate(0, 0, -0.045);
    const starMat = new THREE.MeshStandardMaterial({ color: 0xffc94a, metalness: 0.5, roughness: 0.28, flatShading: true, emissive: 0x9a5a00, emissiveIntensity: 0.4 });
    const inner = new THREE.Mesh(starGeo, starMat);
    inner.position.set(0.2, 0.1, 0.02);
    g.add(inner);
    const light = new THREE.PointLight(0xffe6b0, 12, 0, 2); light.position.set(2.4, pos.y + 1.6, 3.4); scene.add(light);
    const halo = skySprite(haloTex, C.gold, 0.6);
    halo.scale.setScalar(2.6); scene.add(halo);
    return {
      anchor: pos,
      update(t, _dt, lit, rays) {
        g.scale.setScalar(Math.max(lit * (1 + (1 - lit) * 0.6), 0.0001));
        g.rotation.y = Math.sin(t * 0.9) * 0.5 + (1 - lit) * 6;
        g.position.y = pos.y + Math.sin(t * 1.6) * 0.03;
        burst.position.copy(g.position);
        halo.position.copy(g.position);
        halo.scale.setScalar(2.6 + rays * 1.4); halo.material.opacity = (0.6 + rays * 0.25) * lit;
        light.intensity = (12 + rays * 4) * lit;
      },
      dispose() { scene.remove(g, light, halo); disposeTree(g); disposeTree(halo); },
    };
  }

  if (style === 'crystal') {
    const g = new THREE.Group(); g.position.copy(pos); scene.add(g);
    const verts: number[] = [];
    const longR = 0.62, shortR = 0.38, bw = 0.11, bd = 0.075;
    const pushTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3): void => { verts.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z); };
    for (let i = 0; i < 8; i++) {
      const a = Math.PI / 2 + (i * Math.PI) / 4; const r = i % 2 === 0 ? longR : shortR;
      const dir = new THREE.Vector3(Math.cos(a), Math.sin(a), 0);
      const perp = new THREE.Vector3(-Math.sin(a), Math.cos(a), 0);
      const tip = dir.clone().multiplyScalar(r);
      const zAxis = new THREE.Vector3(0, 0, 1);
      const ring = [
        perp.clone().multiplyScalar(bw).addScaledVector(zAxis, bd),
        perp.clone().multiplyScalar(-bw).addScaledVector(zAxis, bd),
        perp.clone().multiplyScalar(-bw).addScaledVector(zAxis, -bd),
        perp.clone().multiplyScalar(bw).addScaledVector(zAxis, -bd),
      ];
      for (let k = 0; k < 4; k++) pushTri(tip, ring[k]!, ring[(k + 1) % 4]!);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: 0xf0b43c, metalness: 0.55, roughness: 0.32, flatShading: true, emissive: 0x6b3f00, emissiveIntensity: 0.35 });
    g.add(new THREE.Mesh(geo, mat));
    const l1 = new THREE.PointLight(0xfff1cf, 16, 0, 2); l1.position.set(2.4, pos.y + 1.6, 3.4); scene.add(l1);
    const l2 = new THREE.PointLight(0xa9ecff, 10, 0, 2); l2.position.set(-2.6, pos.y - 0.9, 2.6); scene.add(l2);
    const l3 = new THREE.PointLight(0xffc56b, 7, 0, 2); l3.position.set(0.4, pos.y - 1.4, 2.2); scene.add(l3);
    const coreMat = new THREE.SpriteMaterial({ map: haloTex, color: 0xffe2a0, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending });
    const core = new THREE.Sprite(coreMat); core.position.copy(pos); scene.add(core);
    return {
      anchor: pos,
      update(t, dt, lit, rays) {
        g.scale.setScalar(Math.max(lit * (1 + (1 - lit) * 0.5), 0.0001));
        g.rotation.y += dt * 0.55;
        core.scale.setScalar(Math.max(lit * (0.69 + rays * 0.33) * (0.94 + 0.06 * Math.sin(t * 2.1)), 0.0001));
        coreMat.opacity = (0.5 + rays * 0.1) * lit;
        mat.emissiveIntensity = 0.35 + rays * 0.15;
        l1.intensity = (16 + rays * 6) * lit; l2.intensity = 10 * lit; l3.intensity = 7 * lit;
      },
      dispose() { scene.remove(g, l1, l2, l3, core); disposeTree(g); disposeTree(core); },
    };
  }

  if (style === 'beacon') {
    const g = new THREE.Group(); g.position.copy(pos); scene.add(g);
    const streakTex = streakTexture();
    const planeGeo = new THREE.PlaneGeometry(1, 1);
    const mkMat = (color: number, opacity: number): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ map: streakTex, color, transparent: true, opacity, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending });
    interface Spike { m: THREE.Mesh; mat: THREE.MeshBasicMaterial; len: number; wid: number; op: number; phase: number; speed: number }
    const spikes: Spike[] = [];
    const addSpike = (angle: number, len: number, wid: number, op: number, color: number, phase: number, speed: number, soft = false): void => {
      const mat = mkMat(color, op); const m = new THREE.Mesh(planeGeo, mat);
      m.rotation.z = angle; m.renderOrder = 20;
      g.add(m);
      spikes.push({ m, mat, len, wid: soft ? wid * 3.2 : wid, op: soft ? op * 0.45 : op, phase, speed });
    };
    const defs: [number, number, number, number][] = [
      [Math.PI / 2, 3.0, 0.11, 0.95], [-Math.PI / 2, 3.8, 0.13, 1.0],
      [0, 2.6, 0.1, 0.9], [Math.PI, 2.6, 0.1, 0.9],
      [Math.PI / 4, 1.35, 0.075, 0.75], [-Math.PI / 4, 1.35, 0.075, 0.75],
      [(3 * Math.PI) / 4, 1.35, 0.075, 0.75], [(-3 * Math.PI) / 4, 1.35, 0.075, 0.75],
    ];
    defs.forEach(([ang, len, wid, op], i) => {
      addSpike(ang, len, wid, op, 0xfff0cc, i * 1.13, 1.4 + (i % 3) * 0.4);
      addSpike(ang, len * 1.05, wid, op, 0xffc65a, i * 1.13 + 0.4, 1.4 + (i % 3) * 0.4, true);
    });
    const coreMat = new THREE.SpriteMaterial({ map: haloTex, color: 0xfff7e2, transparent: true, opacity: 1, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending });
    const core = new THREE.Sprite(coreMat); core.renderOrder = 21; g.add(core);
    const glowMat = new THREE.SpriteMaterial({ map: haloTex, color: 0xffd27a, transparent: true, opacity: 0.55, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending });
    const glow = new THREE.Sprite(glowMat); glow.renderOrder = 19; g.add(glow);
    const flare = new THREE.Group(); g.add(flare);
    const flareSpikes: Spike[] = [];
    const fadd = (ang: number, len: number, wid: number): void => {
      const mat = mkMat(0xfff3d6, 0); const m = new THREE.Mesh(planeGeo, mat); m.rotation.z = ang; m.renderOrder = 22;
      flare.add(m); flareSpikes.push({ m, mat, len, wid, op: 1, phase: 0, speed: 0 });
    };
    fadd(0, 5.2, 0.08); fadd(Math.PI / 2, 5.2, 0.08); fadd(Math.PI / 4, 3.4, 0.05); fadd(-Math.PI / 4, 3.4, 0.05);
    flare.visible = false;
    return {
      anchor: pos,
      update(t, _dt, lit, rays) {
        g.quaternion.copy(camera.quaternion);
        g.scale.setScalar(Math.max(lit, 0.0001));
        for (const s of spikes) {
          const tw = 0.78 + 0.22 * Math.sin(t * s.speed + s.phase);
          s.m.scale.set(s.len * (1 + rays * 0.25) * (0.9 + 0.1 * tw), s.wid * (1 + rays * 0.2), 1);
          s.mat.opacity = s.op * tw * (1 + rays * 0.3) * lit;
        }
        const pulse = 0.88 + 0.12 * Math.sin(t * 2.3);
        core.scale.setScalar(Math.max(lit * 1.05 * (1 + rays * 0.3) * pulse, 0.0001));
        coreMat.opacity = Math.min(1, 0.95 * lit);
        glow.scale.setScalar(Math.max(lit * (2.6 + rays * 0.8) * (0.92 + 0.08 * Math.sin(t * 1.4)), 0.0001));
        glowMat.opacity = (0.5 + rays * 0.2) * lit;
        const cyc = ((t % 6) + 6) % 6;
        const sweep = cyc < 2.0 ? Math.sin((cyc / 2.0) * Math.PI) : 0;
        flare.visible = sweep > 0.001 && lit > 0.001;
        flare.rotation.z = -0.5 + (cyc / 2.0) * 1.0;
        const fs = 0.6 + sweep * 0.9;
        for (const s of flareSpikes) {
          s.m.scale.set(s.len * fs * (1 + rays * 0.25), s.wid * (0.8 + sweep * 0.6), 1);
          s.mat.opacity = sweep * 0.85 * lit;
        }
      },
      dispose() { scene.remove(g); disposeTree(g); streakTex.dispose(); },
    };
  }

  if (style === 'particles') {
    const g = new THREE.Group(); g.position.copy(pos); scene.add(g);
    const k = PARTICLE_STAR_R / 0.6;   // keep the prototype's core and orbiters in proportion to the star
    const mat = glowMaterial(0.17, 0.95, Q.pixelRatio); registerMat(mat);
    g.add(new THREE.Points(pointsGeometry(particleStarDots(PARTICLE_STAR_R, Q.low)), mat));
    const coreMat = new THREE.SpriteMaterial({ map: haloTex, color: 0xffd27a, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending });
    const core = new THREE.Sprite(coreMat); core.scale.setScalar(1.4 * k); g.add(core);
    const orbiters = [0, 1, 2].map((i) => {
      const sm = new THREE.SpriteMaterial({ map: haloTex, color: i === 1 ? 0xffffff : 0xffd67a, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending });
      const sp = new THREE.Sprite(sm); g.add(sp);
      return { sp, sm, r: (0.78 + i * 0.09) * k, speed: (0.9 + i * 0.35) * (i === 1 ? -1 : 1), phase: i * 2.1, tilt: 0.35 + i * 0.15, base: (0.2 + i * 0.04) * k };
    });
    return {
      anchor: pos,
      update(t, _dt, lit, rays) {
        g.quaternion.copy(camera.quaternion);
        g.scale.setScalar(Math.max(lit * (1 + rays * 0.12) * (1 + 0.03 * Math.sin(t * 1.8)), 0.0001));
        (mat.uniforms.uOpacity as { value: number }).value = 0.95 * lit;
        core.scale.setScalar(Math.max(lit * (1.3 + rays * 0.8) * (0.92 + 0.08 * Math.sin(t * 1.6)) * k, 0.0001));
        coreMat.opacity = (0.28 + rays * 0.22) * lit;
        for (const o of orbiters) {
          const a = t * o.speed + o.phase;
          o.sp.position.set(Math.cos(a) * o.r, Math.sin(a) * o.r * Math.cos(o.tilt), Math.sin(a) * o.r * Math.sin(o.tilt) + 0.15);
          o.sp.scale.setScalar(Math.max(lit * o.base * (0.75 + 0.35 * Math.sin(t * 3.2 + o.phase)), 0.0001));
          o.sm.opacity = (0.8 + 0.2 * Math.sin(t * 4 + o.phase)) * lit;
        }
      },
      dispose() { scene.remove(g); disposeTree(g); },
    };
  }

  if (style === 'neon') {
    const g = new THREE.Group(); g.position.copy(pos); scene.add(g);
    class RoundedStarCurve extends THREE.Curve<THREE.Vector3> {
      private corners: { entry: THREE.Vector2; ctrl: THREE.Vector2; exit: THREE.Vector2 }[];
      constructor(outer: number, inner: number, cut: number) {
        super();
        const pts = Array.from({ length: 10 }, (_, i) => { const a = Math.PI / 2 + (i * Math.PI) / 5; const r = i % 2 === 0 ? outer : inner; return new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r); });
        this.corners = pts.map((p, i) => {
          const prev = pts[(i + 9) % 10]!, next = pts[(i + 1) % 10]!;
          return { entry: p.clone().add(prev.clone().sub(p).setLength(cut)), ctrl: p, exit: p.clone().add(next.clone().sub(p).setLength(cut)) };
        });
      }
      override getPoint(t: number, target = new THREE.Vector3()): THREE.Vector3 {
        const u = ((((t % 1) + 1) % 1) * this.corners.length); const i = Math.floor(u) % this.corners.length; const f = u - Math.floor(u);
        const c = this.corners[i]!; const g1 = 1 - f;
        return target.set(g1 * g1 * c.entry.x + 2 * g1 * f * c.ctrl.x + f * f * c.exit.x, g1 * g1 * c.entry.y + 2 * g1 * f * c.ctrl.y + f * f * c.exit.y, 0);
      }
    }
    const neonMat = (): THREE.ShaderMaterial => new THREE.ShaderMaterial({
      uniforms: { uPulse: { value: 0 }, uLit: { value: 1 }, uRays: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform float uPulse; uniform float uLit; uniform float uRays; varying vec2 vUv;
        void main(){
          float d = abs(fract(vUv.x - uPulse + 0.5) - 0.5);
          float pulse = exp(-d * d * 380.0);
          vec3 base = vec3(1.35, 0.72, 0.14) * (0.78 + 0.35 * uRays);
          vec3 c = base + pulse * vec3(1.6, 1.42, 1.05) * (2.0 + uRays);
          gl_FragColor = vec4(c * uLit, 1.0);
        }`,
    });
    const outerCurve = new RoundedStarCurve(0.52, 0.26, 0.12);
    const innerCurve = new RoundedStarCurve(0.36, 0.18, 0.085);
    const mOuter = neonMat(), mInner = neonMat();
    g.add(new THREE.Mesh(new THREE.TubeGeometry(outerCurve, 220, 0.032, 8, true), mOuter));
    g.add(new THREE.Mesh(new THREE.TubeGeometry(innerCurve, 160, 0.016, 6, true), mInner));
    const haloMat = new THREE.SpriteMaterial({ map: haloTex, color: 0xffc04a, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending });
    const halo = new THREE.Sprite(haloMat); halo.scale.setScalar(2.4); halo.position.z = -0.05; g.add(halo);
    return {
      anchor: pos,
      update(t, _dt, lit, rays) {
        g.quaternion.copy(camera.quaternion);
        g.scale.setScalar(Math.max(lit, 0.0001));
        const p = ((t / 3) % 1 + 1) % 1;
        for (const m of [mOuter, mInner]) {
          (m.uniforms.uPulse as { value: number }).value = p;
          (m.uniforms.uLit as { value: number }).value = lit;
          (m.uniforms.uRays as { value: number }).value = rays;
        }
        halo.scale.setScalar(Math.max(lit * (2.2 + rays * 1.1), 0.0001));
        haloMat.opacity = (0.38 + rays * 0.22) * lit;
      },
      dispose() { scene.remove(g); disposeTree(g); },
    };
  }

  // snowflake
  const g = new THREE.Group(); g.position.copy(pos); scene.add(g);
  const rot = new THREE.Group(); g.add(rot);
  const parts: THREE.BufferGeometry[] = [];
  const addBar = (r0: number, r1: number, wid: number, dep: number, angle: number): void => {
    const b = new THREE.BoxGeometry(wid, r1 - r0, dep);
    b.translate(0, (r0 + r1) / 2, 0); b.rotateZ(angle); parts.push(b);
  };
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / 3;
    addBar(0.06, 0.62, 0.038, 0.05, a);
    for (const [rr, bl] of [[0.24, 0.2], [0.42, 0.14]] as const) {
      for (const s of [-1, 1]) {
        const px = Math.cos(a) * rr, py = Math.sin(a) * rr; const ba = a + (s * Math.PI) / 3;
        const b = new THREE.BoxGeometry(0.03, bl, 0.045); b.translate(0, bl / 2, 0); b.rotateZ(ba); b.translate(px, py, 0); parts.push(b);
      }
    }
  }
  const merged = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  const iceMat = new THREE.MeshStandardMaterial({ color: 0xdff4ff, emissive: 0x7cc4f0, emissiveIntensity: 0.85, metalness: 0.45, roughness: 0.22, flatShading: true });
  rot.add(new THREE.Mesh(merged, iceMat));
  const hs = new THREE.Shape();
  hs.moveTo(0, -0.07); hs.bezierCurveTo(-0.12, -0.02, -0.12, 0.07, -0.045, 0.07); hs.bezierCurveTo(-0.015, 0.07, 0, 0.05, 0, 0.035);
  hs.bezierCurveTo(0, 0.05, 0.015, 0.07, 0.045, 0.07); hs.bezierCurveTo(0.12, 0.07, 0.12, -0.02, 0, -0.07);
  const heartGeo = new THREE.ExtrudeGeometry(hs, { depth: 0.035, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 1 });
  heartGeo.translate(0, 0, -0.0175);
  const heartMat = new THREE.MeshStandardMaterial({ color: 0xffc84a, metalness: 0.85, roughness: 0.25, emissive: 0x8a4a00, emissiveIntensity: 0.7 });
  const heart = new THREE.Mesh(heartGeo, heartMat); heart.position.z = 0.04; rot.add(heart);
  const l1 = new THREE.PointLight(0xdff2ff, 60, 0, 2); l1.position.set(2.2, pos.y + 1.4, 3.6); scene.add(l1);
  const l2 = new THREE.PointLight(0xffe0b0, 35, 0, 2); l2.position.set(-2.4, pos.y - 0.6, 2.8); scene.add(l2);
  const haloMat = new THREE.SpriteMaterial({ map: haloTex, color: 0xbfe6ff, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending });
  const halo = new THREE.Sprite(haloMat); halo.scale.setScalar(2); g.add(halo);
  const glitTex = starTexture();
  const glit = Array.from({ length: 7 }, (_, i) => {
    const sm = new THREE.SpriteMaterial({ map: glitTex, color: i % 3 === 0 ? 0xffe3a0 : 0xeaf8ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    const sp = new THREE.Sprite(sm); rot.add(sp);
    const a = i * 1.9 + 0.4; const r = 0.45 + (i % 3) * 0.14;
    sp.position.set(Math.cos(a) * r, Math.sin(a) * r, 0.08);
    return { sp, sm, phase: i * 1.37, base: 0.14 + (i % 3) * 0.04 };
  });
  return {
    anchor: pos,
    update(t, dt, lit, rays) {
      g.quaternion.copy(camera.quaternion);
      g.scale.setScalar(Math.max(lit * (1 + rays * 0.08), 0.0001));
      rot.rotation.z += dt * 0.25;
      iceMat.emissiveIntensity = 0.85 + rays * 0.45;
      halo.scale.setScalar(Math.max(lit * (1.8 + rays * 1.0), 0.0001));
      haloMat.opacity = (0.3 + rays * 0.2) * lit;
      for (const s of glit) {
        const tw = Math.pow(Math.max(0, Math.sin(t * 1.7 + s.phase)), 3);
        s.sp.scale.setScalar(Math.max(lit * s.base * (0.5 + tw * 1.6), 0.0001));
        s.sm.opacity = tw * lit;
      }
    },
    dispose() { scene.remove(g, l1, l2); disposeTree(g); glitTex.dispose(); },
  };
}

const AURORA_FRAG = /* glsl */ `
  uniform float uTime; uniform float uPhase; uniform float uSpeed; uniform float uOpacity; uniform vec3 uColorA; uniform vec3 uColorB;
  varying vec2 vUv;
  float hash(float n) { return fract(sin(n) * 43758.5453); }
  float noise(float x) { float i = floor(x); float f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(hash(i), hash(i + 1.0), f); }
  void main() {
    float x = vUv.x; float y = vUv.y;
    float t = uTime * uSpeed + uPhase;
    float rays = noise(x * 8.0 + t * 0.5) * 0.55 + noise(x * 21.0 - t * 0.85) * 0.3 + noise(x * 43.0 + t * 1.2) * 0.15;
    rays = pow(clamp(rays, 0.0, 1.0), 2.2);
    float fold = sin(x * 4.2 + t * 0.35) * 0.07 + sin(x * 9.0 - t * 0.22) * 0.025;
    float yy = y + fold;
    float band = smoothstep(0.0, 0.22, yy) * (1.0 - smoothstep(0.5, 1.0, yy));
    float vfade = smoothstep(0.0, 0.32, y) * (1.0 - smoothstep(0.62, 1.0, y));
    float curtain = band * vfade * (0.35 + 0.65 * rays);
    float edge = smoothstep(0.0, 0.14, x) * (1.0 - smoothstep(0.86, 1.0, x));
    float a = curtain * edge * uOpacity;
    vec3 c = mix(uColorA, uColorB, smoothstep(0.25, 0.95, yy + 0.2 * sin(x * 3.0 + t * 0.2)));
    c *= 0.5 + rays * 0.55;
    gl_FragColor = vec4(c, a);
  }`;

export function buildSky(style: SkyStyle, ctx: SkyCtx): SkyCtl {
  const { scene, haloTex, camera, Q, registerMat } = ctx;
  if (style === 'moon') {
    const moon = new THREE.Mesh(new THREE.ExtrudeGeometry(crescentShape(0.62, 0.52, 0.3), { depth: 0.14, bevelEnabled: false, curveSegments: 28 }), new THREE.MeshBasicMaterial({ color: col(C.gold).multiplyScalar(0.8) }));
    moon.rotation.z = Math.PI * 0.1; scene.add(moon);
    const haloMat = new THREE.SpriteMaterial({ map: haloTex, color: C.gold, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending });
    const moonHalo = new THREE.Sprite(haloMat); moonHalo.scale.setScalar(3.4); scene.add(moonHalo);
    return {
      resize(w, h) { moon.position.x = Math.min(1.45, 0.8 + (w / h) * 1.4); moon.position.y = 4.7; },
      update(t, _dt, lit) {
        moon.scale.setScalar(Math.max(lit, 0.0001)); haloMat.opacity = 0.45 * lit;
        moon.position.y = 4.7 + Math.sin(t * 0.7) * 0.06;
        moonHalo.position.set(moon.position.x + 0.2, moon.position.y, -0.2);
      },
      dispose() { scene.remove(moon, moonHalo); disposeTree(moon); disposeTree(moonHalo); },
    };
  }
  if (style === 'realistic') {
    const tex = moonTexture();
    const discMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 1, color: new THREE.Color('#cfc6b0').multiplyScalar(0.45) });
    const disc = new THREE.Mesh(new THREE.PlaneGeometry(1.32, 1.32), discMat); scene.add(disc);
    const haloMat = new THREE.SpriteMaterial({ map: haloTex, color: 0xcfe2ee, transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending });
    const halo = new THREE.Sprite(haloMat); halo.scale.setScalar(2.1); scene.add(halo);
    const wispTex = wispTexture();
    const wisps = [0, 1].map((i) => {
      const m = new THREE.MeshBasicMaterial({ map: wispTex, transparent: true, opacity: 0.2, depthWrite: false, color: i === 0 ? 0xb9c9d8 : 0xa9bdd0 });
      const w = new THREE.Mesh(new THREE.PlaneGeometry(i === 0 ? 2.6 : 2, i === 0 ? 0.75 : 0.55), m);
      scene.add(w);
      return { w, m, phase: i * 2.3, speed: i === 0 ? 0.11 : 0.17, baseOp: i === 0 ? 0.22 : 0.16 };
    });
    let x = 1.45, y = 4.78;
    return {
      resize(w, h) { x = Math.min(1.42, 0.75 + (w / h) * 1.35); y = 4.78; },
      update(t, _dt, lit) {
        disc.position.set(x, y, 0.05); disc.quaternion.copy(camera.quaternion); disc.scale.setScalar(Math.max(lit, 0.0001)); discMat.opacity = lit;
        halo.position.set(x, y, -0.1); halo.scale.setScalar(Math.max(lit * 2.1, 0.0001)); haloMat.opacity = 0.1 * lit;
        wisps.forEach((ws, i) => {
          ws.w.position.set(x + Math.sin(t * ws.speed + ws.phase) * 0.32 + (i === 0 ? -0.12 : 0.14), y + (i === 0 ? -0.12 : 0.18) + Math.sin(t * 0.21 + ws.phase) * 0.05, 0.16 + i * 0.02);
          ws.w.quaternion.copy(camera.quaternion); ws.w.rotateZ(i === 0 ? -0.12 : 0.1);
          ws.w.scale.setScalar(Math.max(lit, 0.0001));
          ws.m.opacity = ws.baseOp * lit * (0.75 + 0.25 * Math.sin(t * 0.33 + ws.phase));
        });
      },
      dispose() {
        scene.remove(disc, halo, ...wisps.map((w) => w.w));
        disposeTree(disc); disposeTree(halo); wisps.forEach((w) => disposeTree(w.w));
        tex.dispose(); wispTex.dispose();
      },
    };
  }
  if (style === 'thin') {
    const tex = crescentTexture();
    const mat = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color('#dfe8ee').multiplyScalar(0.5), transparent: true, depthWrite: false, opacity: 1 });
    const g = new THREE.Group(); scene.add(g);
    const disc = new THREE.Mesh(new THREE.PlaneGeometry(1.45, 1.45), mat); disc.rotation.z = -0.32; g.add(disc);
    const haloMat = new THREE.SpriteMaterial({ map: haloTex, color: 0xc9dcf2, transparent: true, opacity: 0.08, depthWrite: false, blending: THREE.AdditiveBlending });
    const halo = new THREE.Sprite(haloMat); halo.scale.setScalar(2.2); g.add(halo);
    const starTex = starTexture();
    const stars: [number, number, number][] = [[-0.62, 0.5, 0.09], [0.55, -0.52, 0.08], [-0.5, -0.42, 0.07], [0.62, 0.46, 0.075], [0.05, 0.68, 0.06], [-0.78, 0.08, 0.055]];
    const twinkles = stars.map(([sx, sy, sz], i) => {
      const sm = new THREE.SpriteMaterial({ map: starTex, color: i % 2 ? 0xdfeeff : 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
      const sp = new THREE.Sprite(sm); sp.position.set(sx, sy, 0.05); g.add(sp);
      return { sp, sm, phase: i * 1.7, base: sz, speed: 1.4 + (i % 3) * 0.6 };
    });
    let x = 1.45, y = 4.78;
    return {
      resize(w, h) { x = Math.min(1.42, 0.78 + (w / h) * 1.3); y = 4.78; },
      update(t, _dt, lit) {
        g.position.set(x, y, 0.04); g.quaternion.copy(camera.quaternion);
        g.scale.setScalar(Math.max(lit, 0.0001));
        mat.opacity = lit; haloMat.opacity = 0.08 * lit;
        for (const s of twinkles) {
          const tw = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(t * s.speed + s.phase), 2);
          s.sp.scale.setScalar(Math.max(lit * s.base * (0.8 + tw * 0.8), 0.0001)); s.sm.opacity = tw * lit;
        }
      },
      dispose() { scene.remove(g); disposeTree(g); tex.dispose(); starTex.dispose(); },
    };
  }
  if (style === 'backlight') {
    const tex = backlightTexture();
    const mat = new THREE.SpriteMaterial({ map: tex, color: 0xffffff, transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending });
    const glow = new THREE.Sprite(mat); glow.position.set(0, 4.9, -7); glow.scale.setScalar(5.4); scene.add(glow);
    return {
      resize(_w, _h) {},
      update(t, _dt, lit) {
        glow.scale.setScalar(Math.max(lit * 5.4 * (1 + 0.01 * Math.sin(t * 0.4)), 0.0001));
        mat.opacity = lit;
      },
      dispose() { scene.remove(glow); disposeTree(glow); tex.dispose(); },
    };
  }
  if (style === 'aurora' || style === 'silver' || style === 'gold' || style === 'diamond') {
    const geo = new THREE.PlaneGeometry(1, 1);
    const bands = auroraBandDefs(Q.low, style).map((d) => {
      const mat = new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uPhase: { value: d.phase }, uSpeed: { value: d.speed }, uOpacity: { value: 0.5 }, uColorA: { value: col(d.a) }, uColorB: { value: col(d.b) } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: AURORA_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(d.x, d.y, d.z);
      mesh.scale.set(d.scaleX, d.scaleY, 1);
      mesh.rotation.z = d.rotation;
      scene.add(mesh);
      return { mesh, mat };
    });
    const bandOpacity = style === 'aurora' ? 0.34 : 0.42;   // a level sky is a reward: a little brighter than the everyday aurora
    const starsMat = glowMaterial(0.1, 0.85, Q.pixelRatio); registerMat(starsMat);
    // the diamond sky (25 friends) is the richest: more stars in it
    const stars = new THREE.Points(pointsGeometry(starfieldDots(style === 'diamond' ? (Q.low ? 90 : 160) : Q.low ? 55 : 95)), starsMat);
    scene.add(stars);
    return {
      resize(_w, _h) {},
      update(t, _dt, lit) {
        for (const b of bands) {
          (b.mat.uniforms.uTime as { value: number }).value = t;
          (b.mat.uniforms.uOpacity as { value: number }).value = bandOpacity * lit;
        }
        (starsMat.uniforms.uOpacity as { value: number }).value = 0.85 * lit;
      },
      dispose() {
        for (const b of bands) { scene.remove(b.mesh); b.mat.dispose(); }
        geo.dispose(); scene.remove(stars); disposeTree(stars);
      },
    };
  }
  // none: sparse twinkling starfield + one shooting star every ~7 s
  const starsMat = glowMaterial(0.1, 0.9, Q.pixelRatio); registerMat(starsMat);
  const stars = new THREE.Points(pointsGeometry(starfieldDots(Q.low ? 70 : 120)), starsMat);
  scene.add(stars);
  const tailTex = tailTexture();
  const shoot = new THREE.Group(); scene.add(shoot);
  const tailMat = new THREE.MeshBasicMaterial({ map: tailTex, transparent: true, opacity: 0, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending });
  const tail = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), tailMat); tail.renderOrder = 15; shoot.add(tail);
  const headMat = new THREE.SpriteMaterial({ map: haloTex, color: 0xfff6df, transparent: true, opacity: 0, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending });
  const head = new THREE.Sprite(headMat); head.renderOrder = 16; shoot.add(head);
  const from = new THREE.Vector3(-2.7, 7.0, -3.2); const to = new THREE.Vector3(1.6, 5.3, -3.8);
  const dir = to.clone().sub(from); const ang = Math.atan2(dir.y, dir.x);
  shoot.visible = false;
  return {
    resize(_w, _h) {},
    update(t, _dt, lit) {
      (starsMat.uniforms.uOpacity as { value: number }).value = 0.9 * lit;
      const cyc = ((t % 7) + 7) % 7; const dur = 1.15;
      if (cyc < dur) {
        const k = cyc / dur; const e = k * k * (3 - 2 * k);
        shoot.position.lerpVectors(from, to, e);
        const fade = Math.sin(Math.min(k / 0.25, 1) * Math.PI * 0.5) * Math.min((1 - k) / 0.35, 1);
        const L = 1.6 * (0.45 + 0.55 * k);
        tail.rotation.z = ang; tail.scale.set(L, 0.09, 1);
        tail.position.set(-Math.cos(ang) * L / 2, -Math.sin(ang) * L / 2, 0);
        tailMat.opacity = fade * 0.9 * lit; headMat.opacity = fade * lit; head.scale.setScalar(Math.max(fade * 0.5 * lit, 0.0001));
        shoot.visible = true;
      } else shoot.visible = false;
    },
    dispose() { scene.remove(stars, shoot); disposeTree(stars); disposeTree(shoot); tailTex.dispose(); },
  };
}
