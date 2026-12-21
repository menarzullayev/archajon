// Shared low-level pieces of the glowing tree scene (particles, glow material, textures, star shapes).
// Used by glowScene.ts and sky.ts so the star and sky styles can live in their own module without a cycle.
import * as THREE from 'three';

export const C = { bg: '#012727', teal: '#157670', tealGlow: '#2fc4b4', snow: '#dbf2f3', mint: '#b7e4e4', gold: '#fdbb41' } as const;
export const H = 4.2;          // tree height
export const R0 = 1.75;        // base radius
export const TIERS = 3;
export const col = (h: string): THREE.Color => new THREE.Color(h);
export const rnd = (a: number, b: number): number => a + Math.random() * (b - a);

export interface Quality { low: boolean; reduced: boolean; pixelRatio: number }

export interface Dot { pos: [number, number, number]; color: THREE.Color; scale: number; speed?: number; birth?: number; from?: [number, number, number]; delay?: number }

const VERT = /* glsl */ `
  uniform float uTime; uniform float uSize; uniform float uPixel; uniform float uIntro; uniform float uLife; uniform vec3 uTint; uniform float uTintK; uniform float uDay;
  attribute float aScale; attribute float aPhase; attribute float aSpeed; attribute float aBirth; attribute vec3 aColor; attribute vec3 aFrom; attribute float aDelay;
  varying vec3 vColor; varying float vTw;
  float easeOutBack(float x){ float c1=1.70158; float c3=c1+1.0; float t=x-1.0; return 1.0 + c3*t*t*t + c1*t*t; }
  void main(){
    // a young tree is pale and cold; its colours come with uLife, and a level's sparkle takes a share (uTintK) of the particles
    float lum = dot(aColor, vec3(0.3, 0.59, 0.11));
    vColor = mix(vec3(0.62, 0.8, 0.92) * lum * 0.75, aColor, uLife);
    vColor = mix(vColor, uTint * max(lum, 0.55) * 1.25, step(1.0 - uTintK, fract(aPhase * 7.31)));
    vTw = (0.62 + 0.38 * sin(uTime * aSpeed + aPhase)) * mix(0.6, 1.0, uLife);
    float born = clamp((uTime - aBirth) / 0.75, 0.0, 1.0);
    float grow = aBirth > 1e8 ? 0.0 : easeOutBack(born);
    float breathe = 1.0 + 0.18 * sin(uTime * 1.7 + aPhase * 6.2831);
    // intro: each particle flies from aFrom to its place, the lower ones first (aDelay), easing out
    float k = uIntro > 0.0 ? clamp((uTime - aDelay * uIntro) / (uIntro * 0.6), 0.0, 1.0) : 1.0;
    float e = 1.0 - pow(1.0 - k, 3.0);
    vec3 p = mix(aFrom, position, e);
    vTw *= mix(1.8, 1.0, e);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = aScale * uSize * uPixel * breathe * max(grow, 0.0) * (300.0 / -mv.z) * (1.0 + 0.3 * uDay);
    gl_Position = projectionMatrix * mv;
  }`;
const FRAG = /* glsl */ `
  uniform float uOpacity; uniform float uDay; varying vec3 vColor; varying float vTw;
  void main(){
    float d = length(gl_PointCoord - 0.5);
    float core = 1.0 - smoothstep(0.0, 0.5, d); float glow = exp(-d * 6.0); float hot = 1.0 - smoothstep(0.0, 0.18, d);
    // idea 46, daylight: solid needles on a bright sky (normal blending); the light comes from the sky, so no glow halo
    if (uDay > 0.5) {
      float da = smoothstep(0.5, 0.32, d) * uOpacity;
      if (da < 0.02) discard;
      // the night's teal needles become an evergreen; gold (garlands, star) stays gold and the near-white dots are snow on the branches
      float l = dot(vColor, vec3(0.3, 0.59, 0.11));
      vec3 c = vColor.r > vColor.g * 0.85 ? vColor * 0.92
             : l > 0.66 ? vec3(0.97, 0.99, 1.0)
             : mix(vec3(0.05, 0.3, 0.22), vec3(0.16, 0.52, 0.36), clamp(l * 1.6, 0.0, 1.0));
      gl_FragColor = vec4(c * mix(0.78, 1.0, hot) * mix(0.88, 1.0, vTw), da);
      return;
    }
    vec3 c = vColor * (core * 0.95 + glow * 0.5) * vTw + vec3(1.0, 0.97, 0.88) * hot * 0.22 * vTw;
    float a = (core * 0.75 + glow * 0.55) * uOpacity;
    if (a < 0.01) discard;
    gl_FragColor = vec4(c, a);
  }`;
export const glowMaterial = (size: number, opacity: number, pixel: number): THREE.ShaderMaterial => new THREE.ShaderMaterial({
  uniforms: { uTime: { value: 0 }, uSize: { value: size }, uPixel: { value: pixel }, uOpacity: { value: opacity }, uIntro: { value: 0 }, uDay: { value: 0 }, uLife: { value: 1 }, uTint: { value: new THREE.Color(1, 1, 1) }, uTintK: { value: 0 } },
  vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
});

export function pointsGeometry(items: Dot[]): THREE.BufferGeometry {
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

export function radialTexture(size: number, stops: [number, number][], srgb = false): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d')!; const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  stops.forEach(([o, a]) => g.addColorStop(o, `rgba(255,255,255,${a})`));
  x.fillStyle = g; x.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function starShape(outer: number): THREE.Shape {
  const s = new THREE.Shape(); const inner = outer * 0.47;
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / 5; const r = i % 2 === 0 ? outer : inner;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r); else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  return s;
}
/** Outer disc (R at the origin) minus an inner disc (r centred at dx, dy), joined at the two circle intersections. */
export function crescentShape(R: number, r: number, dx: number, dy = 0): THREE.Shape {
  const d = Math.hypot(dx, dy); const phi = Math.atan2(dy, dx);
  const a = (d * d + R * R - r * r) / (2 * d); const h = Math.sqrt(Math.max(R * R - a * a, 0));
  const beta = Math.atan2(h, a); const psi = Math.atan2(h, a - d);
  const s = new THREE.Shape();
  s.moveTo(Math.cos(phi + beta) * R, Math.sin(phi + beta) * R);
  s.absarc(0, 0, R, phi + beta, phi + Math.PI * 2 - beta, false);
  s.absarc(dx, dy, r, phi - psi, phi + psi, true);
  s.closePath();
  return s;
}
export function sparkleShape(r: number): THREE.Shape {
  const k = r * 0.16; const s = new THREE.Shape();
  s.moveTo(0, r); s.quadraticCurveTo(k, k, r, 0); s.quadraticCurveTo(k, -k, 0, -r); s.quadraticCurveTo(-k, -k, -r, 0); s.quadraticCurveTo(-k, k, 0, r);
  return s;
}

/** Disposes every geometry and material under `root` (three ignores a second dispose of the same resource). */
export function disposeTree(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (mat) (Array.isArray(mat) ? mat : [mat]).forEach((x) => x.dispose());
  });
}
