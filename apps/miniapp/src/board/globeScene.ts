// The night globe (owner decision 38): a dark three.js globe, centred on Uzbekistan, with one glowing dot per region (brighter with more trees),
// a gold ring and a "You are here" label on the viewer's region, and a tap on a dot picks that region. Loaded lazily by BoardGlobe.tsx only when WebGL
// works and the person has not asked for less motion; everyone else gets the list.
import * as THREE from 'three';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { radialTexture } from '../tree/sceneKit.ts';
import type { Region } from '../regions.ts';
import { PLACE_CITY, UZ_CENTRE, dotLevel, frontAngles, latLonToVector } from './places.ts';

export interface GlobePlace { region: Region; trees: number; score: number }
export interface GlobeOptions {
  places: readonly GlobePlace[];
  /** The viewer's region: a gold ring and the label `youLabel`. */
  you: Region | null;
  youLabel: string;
  /** Cheaper settings for weak phones and software WebGL. */
  low: boolean;
  /** prefers-reduced-motion: no spin, no pulse; the globe is drawn once and on each drag. */
  reduced: boolean;
  onPick: (region: Region) => void;
}
export interface GlobeScene { dispose(): void }

const GLOW = '#7fd3ff';
const GOLD = '#fdbb41';
const SEA = '#0b2440';
const GRID = '#3d7ab3';
/** Taps closer than this (px) to a dot pick it; a longer pointer move is a drag. */
const TAP_PX = 8;
const HIT_PX = 26;

/** The scene in `host` (which must be positioned); it draws until `dispose`. */
export function createGlobeScene(host: HTMLElement, o: GlobeOptions): GlobeScene {
  const size = () => ({ w: Math.max(1, host.clientWidth), h: Math.max(1, host.clientHeight) });
  const { w, h } = size();
  const renderer = new THREE.WebGLRenderer({ antialias: !o.low, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, o.low ? 1.25 : 2));
  renderer.setSize(w, h);
  const labels = new CSS2DRenderer();
  labels.setSize(w, h);
  Object.assign(labels.domElement.style, { position: 'absolute', inset: '0', pointerEvents: 'none' });
  host.append(renderer.domElement, labels.domElement);
  const el = renderer.domElement;
  el.style.touchAction = 'none';

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, w / h, 0.1, 50);
  camera.position.set(0, 0, 3.6);
  // the globe turns about its own pole; the start angle brings Uzbekistan to the front
  const globe = new THREE.Group();
  const start = frontAngles(UZ_CENTRE);
  globe.rotation.set(start.x, start.y, 0, 'XYZ');
  scene.add(globe);

  const seg = o.low ? 32 : 64;
  const sea = new THREE.Mesh(new THREE.SphereGeometry(1, seg, seg / 2), new THREE.MeshBasicMaterial({ color: SEA }));
  const grid = new THREE.LineSegments(
    new THREE.WireframeGeometry(new THREE.SphereGeometry(1.002, 24, 12)),
    new THREE.LineBasicMaterial({ color: GRID, transparent: true, opacity: 0.22, depthWrite: false }),
  );
  globe.add(sea, grid);
  const halo = new THREE.Mesh(
    new THREE.SphereGeometry(1.12, 48, 32),
    new THREE.MeshBasicMaterial({ color: GLOW, transparent: true, opacity: 0.07, side: THREE.BackSide, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  scene.add(halo);

  const glow = radialTexture(64, [[0, 1], [0.2, 0.7], [0.5, 0.2], [1, 0]]);
  const ring = radialTexture(128, [[0, 0], [0.7, 0], [0.8, 1], [0.9, 0], [1, 0]]);
  const max = Math.max(1, ...o.places.map((p) => p.trees));
  const dots = o.places.map((p, i) => {
    const level = dotLevel(p.trees, max);
    const c = PLACE_CITY[p.region];
    const [x, y, z] = latLonToVector(c.lat, c.lon);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glow, color: new THREE.Color(GLOW).multiplyScalar(0.6 + 0.9 * level), opacity: 0.45 + 0.55 * level,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    sprite.position.set(x * 1.015, y * 1.015, z * 1.015);
    const base = 0.05 + 0.13 * level;
    sprite.scale.setScalar(base);
    globe.add(sprite);
    return { region: p.region, sprite, base, phase: i * 1.7 };
  });

  let youLabel: HTMLElement | null = null;
  let youAt: readonly [number, number, number] = [0, 0, 0];
  let youLabelObj: CSS2DObject | null = null;
  if (o.you && PLACE_CITY[o.you]) {
    const c = PLACE_CITY[o.you];
    const [x, y, z] = latLonToVector(c.lat, c.lon);
    youAt = [x, y, z];
    const marker = new THREE.Sprite(new THREE.SpriteMaterial({ map: ring, color: GOLD, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    marker.position.set(x * 1.02, y * 1.02, z * 1.02);
    marker.scale.setScalar(0.34);
    globe.add(marker);
    // the tag is a plain element; the renderer places its wrapper, the inner box keeps the text above the dot
    const wrap = document.createElement('div');
    const tag = document.createElement('span');
    tag.className = 'glass-chip inline-block whitespace-nowrap rounded-full px-2 py-1 text-xs font-bold';
    tag.textContent = o.youLabel;
    tag.style.transform = 'translate(-50%, -140%)';
    wrap.append(tag);
    youLabel = wrap;
    youLabelObj = new CSS2DObject(wrap);
    youLabelObj.position.set(x * 1.06, y * 1.06, z * 1.06);
    globe.add(youLabelObj);
  }

  const autoSpin = o.reduced ? 0 : 0.0014;
  let drag: { x: number; y: number; moved: number } | null = null;
  let raf = 0;
  const render = (now: number) => {
    const t = now / 1000;
    if (!o.reduced) for (const d of dots) d.sprite.scale.setScalar(d.base * (1 + 0.12 * Math.sin(t * 2 + d.phase)));
    if (youLabel) {
      // the label is hidden while its place is on the far side of the globe
      const front = new THREE.Vector3(...youAt).applyQuaternion(globe.quaternion).z > 0.12;
      youLabel.style.opacity = front ? '1' : '0';
    }
    renderer.render(scene, camera);
    labels.render(scene, camera);
  };
  const loop = (now: number) => {
    if (!drag) globe.rotation.y += autoSpin;
    render(now);
    raf = requestAnimationFrame(loop);
  };
  if (o.reduced) render(0); else raf = requestAnimationFrame(loop);

  // a tap picks the dot nearest to the pointer among those facing the viewer
  const v = new THREE.Vector3();
  const pickAt = (cx: number, cy: number): Region | null => {
    const r = el.getBoundingClientRect();
    let best: Region | null = null;
    let bestD = HIT_PX * HIT_PX;
    for (const d of dots) {
      d.sprite.getWorldPosition(v);
      if (v.z < 0.1) continue;   // far side (the camera looks from +z)
      v.project(camera);
      const px = r.left + ((v.x + 1) / 2) * r.width;
      const py = r.top + ((1 - v.y) / 2) * r.height;
      const dd = (px - cx) ** 2 + (py - cy) ** 2;
      if (dd < bestD) { bestD = dd; best = d.region; }
    }
    return best;
  };
  const down = (e: PointerEvent) => { drag = { x: e.clientX, y: e.clientY, moved: 0 }; el.style.cursor = 'grabbing'; };
  const move = (e: PointerEvent) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
    globe.rotation.y += dx * 0.008;
    globe.rotation.x = Math.max(-1.2, Math.min(1.2, globe.rotation.x + dy * 0.008));
    if (o.reduced) render(0);
  };
  const up = (e: PointerEvent) => {
    if (!drag) return;
    const tap = drag.moved < TAP_PX;
    drag = null;
    el.style.cursor = 'grab';
    if (!tap) return;
    const region = pickAt(e.clientX, e.clientY);
    if (region) o.onPick(region);
  };
  el.style.cursor = 'grab';
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);

  const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
    const s = size();
    renderer.setSize(s.w, s.h);
    labels.setSize(s.w, s.h);
    camera.aspect = s.w / s.h;
    camera.updateProjectionMatrix();
    if (o.reduced) render(0);
  });
  ro?.observe(host);

  return {
    dispose() {
      if (raf) cancelAnimationFrame(raf);
      ro?.disconnect();
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      scene.traverse((obj) => {
        const m = obj as THREE.Mesh;
        m.geometry?.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose();
      });
      if (youLabelObj) globe.remove(youLabelObj);
      glow.dispose();
      ring.dispose();
      renderer.dispose();
      renderer.forceContextLoss();   // a phone keeps only a few WebGL contexts: give this one back at once
      el.remove();
      labels.domElement.remove();
    },
  };
}
