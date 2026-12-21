import './opening.css';
import { useEffect, useRef, useState } from 'react';
import { useStats } from '../../api/hooks.ts';
import { useBoot } from '../../boot.tsx';
import { useI18n } from '../../i18n/index.tsx';
import { cameraAt, captionAt, lightAt, makeLights, OPENING_MS, OPENING_STILL_MS } from './opening.ts';
import { clamp, drawDot, mulberry32, smooth } from './runtime.ts';

const still = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The first opening: one light ("this is you"), the camera draws back, the people around light up, and all the lights are one big tree.
 *  The number of players is the true one from the server and is shown only when the server gives it (above 1 000 real people); there is no other number. */
export function Opening({ onDone }: { onDone: () => void }) {
  const { t, lang } = useI18n();
  const { boot } = useBoot();
  const players = useStats(boot.status === 'ready').data?.players ?? null;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [caption, setCaption] = useState<0 | 1 | 2>(() => (still() ? 2 : 0));
  const [shown, setShown] = useState(0);   // 0..1: how far the number has counted
  const done = useRef(onDone); done.current = onDone;

  useEffect(() => {
    const cv = canvas.current;
    const ctx = cv?.getContext('2d');
    if (!cv || !ctx) { done.current(); return undefined; }
    const nav = navigator as Navigator & { deviceMemory?: number };
    const weak = (nav.deviceMemory ?? 8) <= 3 || (navigator.hardwareConcurrency || 8) <= 4;
    let lights = makeLights(weak ? 420 : 900, mulberry32(2027));
    let ratio = Math.min(window.devicePixelRatio || 1, weak ? 1.25 : 2);
    let w = 0; let h = 0;
    const fit = () => { w = cv.clientWidth; h = cv.clientHeight; cv.width = Math.round(w * ratio); cv.height = Math.round(h * ratio); ctx.setTransform(ratio, 0, 0, ratio, 0, 0); };
    fit();
    const paint = (p: number, sec: number) => {
      const { zoom, pull } = cameraAt(p);
      const tall = Math.min(h * 0.56, w * 1.25);   // the finished tree on the screen
      const you = lights[0]!;
      const fx = you.x - (you.x * pull) / zoom; const fy = you.y - ((you.y - 0.5) * pull) / zoom;   // "you" stays in the picture and glides to its place on the tree
      const cx = w / 2; const cy = h * 0.42;
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter';
      const grow = Math.pow(zoom, 0.55);
      for (let i = lights.length - 1; i >= 0; i--) {
        const l = lights[i]!;
        const on = i === 0 ? 1 : smooth((p - lightAt(l.d)) / 0.08);
        if (on <= 0.01) continue;
        const x = cx + (l.x - fx) * tall * zoom; const y = cy + (l.y - fy) * tall * zoom;
        const size = (i === 0 ? 20 : 8 * l.size) * grow;
        if (x < -size || x > w + size || y < -size || y > h + size) continue;
        const twinkle = 0.72 + 0.28 * Math.sin(sec * 2 + l.phase);
        drawDot(ctx, l.gold ? 'gold' : i % 3 ? 'teal' : 'white', x, y, size, on * twinkle * (i === 0 ? 1 : 0.85));
        if (i === 0) drawDot(ctx, 'white', x, y, size * 0.45, 1);
      }
      // the star on the tip lights last
      const star = smooth((p - 0.74) / 0.1);
      if (star > 0) { const sy = cy + (-0.04 - fy) * tall * zoom; const sx = cx - fx * tall * zoom; drawDot(ctx, 'gold', sx, sy, 150 * star, 0.55 * star); drawDot(ctx, 'white', sx, sy, 40 * star, star); }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    };
    if (still()) {
      const draw = () => { fit(); paint(1, 0); };
      draw(); setShown(1); window.addEventListener('resize', draw);
      const id = window.setTimeout(() => done.current(), OPENING_STILL_MS);
      return () => { window.clearTimeout(id); window.removeEventListener('resize', draw); };
    }
    window.addEventListener('resize', fit);
    const start = performance.now(); let raf = 0; let frames = 0; let ended = false;
    const tick = (now: number) => {
      const p = clamp((now - start) / OPENING_MS);
      // a slow phone: after half a second below ~36 frames per second draw half of the lights, at one pixel per point
      if (++frames === 18 && now - start > 500) { lights = lights.filter((_, i) => i % 2 === 0); ratio = 1; fit(); }
      paint(p, (now - start) / 1000);
      setCaption(captionAt(p)); setShown(Math.round(smooth((p - 0.58) / 0.22) * 50) / 50);
      if (p >= 1 && !ended) { ended = true; done.current(); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', fit); };
  }, []);

  const number = players === null ? null : Math.round(players * shown).toLocaleString(lang === 'ar' ? 'en-US' : 'ru-RU');
  return (
    <div data-name="opening.screen" className="opening">
      <canvas ref={canvas} aria-hidden className="opening-canvas" />
      <button type="button" data-name="opening.skip-button" className="opening-skip" onClick={(e) => { e.stopPropagation(); onDone(); }}>{t('uiOpeningSkip')}</button>
      <div className="opening-text">
        {caption === 2 && number !== null && <p data-name="opening.number" className="opening-number">{number}</p>}
        <p key={caption} data-name="opening.caption" className="opening-caption">{t(caption === 0 ? 'uiOpeningYou' : caption === 1 ? 'uiOpeningNear' : number !== null ? 'uiOpeningPlayers' : 'uiOpeningTogether')}</p>
      </div>
    </div>
  );
}
