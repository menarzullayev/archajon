import '@fontsource-variable/manrope';
import '@fontsource-variable/rubik';
import './landing.css';

const BAUBLES = ['A', 'M', 'D', 'S', 'J', 'Z'];

/** The 3D tree runs wherever it can and nobody asked for less: WebGL2, no reduced motion, no data saver or very slow connection. */
export function canRun3d(): boolean {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (c?.saveData || c?.effectiveType === 'slow-2g' || c?.effectiveType === '2g') return false;
  try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; }
}

async function start3d(): Promise<void> {
  const host = document.getElementById('tree3d');
  const box = document.getElementById('tree');
  if (!host || !box || !canRun3d()) return;   // the picture stays: it is the tree for every device that cannot run 3D
  box.classList.add('wants3d');                // hides the picture at once, so the page never flashes a second look of the tree
  try {
    const { createGlowScene } = await import('./glow-scene.ts');
    createGlowScene(host, BAUBLES);
    requestAnimationFrame(() => requestAnimationFrame(() => box.classList.add('is3d')));
  } catch {
    box.classList.remove('wants3d');           // WebGL refused at the last moment: back to the picture
  }
}

void start3d();
