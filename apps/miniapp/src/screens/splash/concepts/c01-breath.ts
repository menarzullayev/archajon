// Concept 1 "Hozirgi: nafas olayotgan belgi": the existing generated SplashIcon breathes, then dissolves into the home night tree.
import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { SplashIcon } from '../../../ui/SplashIcon.tsx';
import {
  TAU, W, H, clamp, drawBaseGlow, drawDot, drawFlash, drawSky, drawStar, drawStarSparks, drawTree,
  easeInQuad, easeOut, invAt, lerp, makeSky, playAnimation, smooth, TREE, type PlayHandle, type PlayOpts,
} from '../runtime.ts';

const DUR = 2800;

export function play(host: HTMLElement, opts: PlayOpts): PlayHandle {
  return playAnimation(host, opts, DUR, (stage) => {
    const { ctx } = stage;
    const { ctx: ix } = stage.addCanvas();
    const mark = document.createElement('div');
    mark.className = 'sp-c1-mark';
    stage.fx.appendChild(mark);
    const root = createRoot(mark);
    flushSync(() => root.render(createElement(SplashIcon, { className: 'sp-c1-icon' })));
    const sky = makeSky(111, opts.mode === 'short' ? 22 : 40);
    const sparks = opts.mode === 'short' ? 6 : 10;
    const render = (ts: number): void => {
      const iv = invAt(ts);
      ctx.clearRect(0, 0, W, H);
      ix.clearRect(0, 0, W, H);
      const out = iv(1.02, 1.72);
      const home = iv(1.18, 1.98);
      stage.api.setBg(smooth(iv(1.1,2.0)), smooth(iv(1.3,2.25)) * 0.85);
      if (out < 1) {
        const e = easeInQuad(out);
        const s = 1 + e * 1.45;
        const a = 1 - e;
        const breath = Math.sin((ts * TAU) / 1.15 - 0.7);
        const glow = 0.8 + 0.2 * breath;
        ix.save();
        ix.globalCompositeOperation = 'lighter';
        drawDot(ix, 'teal', 150, 298, 255 * s, 0.3 * glow * a);
        drawDot(ix, 'mint', 150, 304, 150 * s, 0.17 * glow * a);
        ix.restore();
        mark.style.opacity = a.toFixed(3);
        mark.style.transform = `scale(${(s * (1 + 0.018 * breath)).toFixed(4)})`;
      } else if (mark.style.opacity !== '0') {
        mark.style.opacity = '0';
      }
      if (home > 0) {
        const h = smooth(home);
        const sc = lerp(0.92, 1, easeOut(home));
        const tw = smooth(iv(1.6, 2.4));
        drawBaseGlow(ctx, h, ts);
        drawSky(ctx, sky, h, ts, null);
        drawTree(ctx, TREE, { alpha: h, s: sc, px: 150, py: 300, ax: 150, ay: 300, time: ts, twinkle: tw });
        const starY = 300 + (106 - 300) * sc;
        const sa = smooth(iv(1.34, 1.88));
        const fl = Math.sin(Math.PI * iv(1.22, 1.98));
        if (fl > 0) drawFlash(ctx, 150, 298, fl * 0.22, 58);
        drawStar(ctx, 150, starY, 22 * sc, sa, 0.85 + 0.15 * Math.sin(ts * 1.8), 0);
        drawStarSparks(ctx, 150, starY, sc, ts, sa, tw, sparks);
      }
    };
    return { render, cleanup: () => root.unmount() };
  });
}
