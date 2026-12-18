import '@fontsource-variable/manrope';
import '@fontsource-variable/rubik';
import './landing.css';

const BAUBLES = ['A', 'M', 'D', 'S', 'J', 'Z'];

/** The 3D tree only where it can run and nobody asked for less: WebGL2, no reduced motion, no data saver or very slow connection. */
export function canRun3d(): boolean {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (c?.saveData || c?.effectiveType === 'slow-2g' || c?.effectiveType === '2g') return false;
  try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; }
}

async function start3d(): Promise<void> {
  const host = document.getElementById('tree3d');
  const box = document.getElementById('tree');
  if (!host || !box || !canRun3d()) return;
  try {
    const { createGlowScene } = await import('./glow-scene.ts');
    createGlowScene(host, BAUBLES);
    // the flat tree stays underneath until the first frames are drawn, then fades out
    requestAnimationFrame(() => requestAnimationFrame(() => box.classList.add('is3d')));
  } catch { /* WebGL refused at the last moment: the flat tree stays */ }
}

const idle = (window as Window & { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
if (idle) idle(() => { void start3d(); }, { timeout: 1500 }); else window.setTimeout(() => { void start3d(); }, 300);
