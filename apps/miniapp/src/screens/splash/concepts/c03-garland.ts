// Concept 3 "Oltin gulchambar chiziladi": the gold spiral garland draws itself around the tree and its dots ignite.
import {
  TAU, W, H, clamp, drawBaseGlow, drawDot, drawFlash, drawRays, drawSeedMark, drawSky, drawStar, drawStarSparks,
  drawTree, easeOutBack, invAt, makeSky, playAnimation, smooth, TREE, type PlayHandle, type PlayOpts,
} from '../runtime.ts';

const DUR = 3000;

interface GPoint { x: number; y: number; u: number }
interface GDot { x: number; y: number; u: number; size: number; col: 'white' | 'mint' | 'gold'; ph: number }

export function play(host: HTMLElement, opts: PlayOpts): PlayHandle {
  return playAnimation(host, opts, DUR, (stage) => {
    const { ctx } = stage;
    const sp: GPoint[] = [];
    const N = 260;
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const t = 0.05 + 0.91 * u;
      const theta = 0.7 + u * TAU * 3.6;
      const rad = t * 94;
      const depth = Math.sin(theta);
      sp.push({ x: 150 + rad * Math.cos(theta), y: 130 + t * 346 + rad * 0.17 * depth, u });
    }
    const d = sp.map((q, k) => `${k ? 'L' : 'M'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join(' ');
    stage.over.innerHTML = `<svg class="sp-garland" viewBox="0 0 300 650" aria-hidden="true">`
      + `<defs><linearGradient id="sp3grad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff6dc"/><stop offset=".42" stop-color="#ffd27a"/><stop offset="1" stop-color="#fdbb41"/></linearGradient>`
      + `<filter id="sp3blur" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="3.6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`
      + `<path class="sp-gp sp-glow" pathLength="1" d="${d}" fill="none" stroke="url(#sp3grad)" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" filter="url(#sp3blur)" stroke-dasharray="1" stroke-dashoffset="1"/>`
      + `<path class="sp-gp sp-core" pathLength="1" d="${d}" fill="none" stroke="#fff8e6" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round" opacity=".85" stroke-dasharray="1" stroke-dashoffset="1"/>`
      + `</svg>`;
    const svg = stage.over.querySelector<SVGSVGElement>('.sp-garland')!;
    const gps = stage.over.querySelectorAll<SVGPathElement>('.sp-gp');
    const dots: GDot[] = [];
    const ND = opts.mode === 'short' ? 54 : 84;
    for (let i = 0; i < ND; i++) {
      const qi = Math.round((i / (ND - 1)) * N);
      const q = sp[qi]!;
      const qa = sp[Math.max(0, qi - 2)]!;
      const qb = sp[Math.min(N, qi + 2)]!;
      const tx = qb.x - qa.x;
      const ty = qb.y - qa.y;
      const tl = Math.hypot(tx, ty) || 1;
      const off = (i % 2 ? 1 : -1) * (5.6 + 1.4 * Math.sin(i * 2.3));
      dots.push({
        x: q.x + (-ty / tl) * off, y: q.y + (tx / tl) * off, u: q.u,
        size: 10.5 + 3.2 * Math.sin(i * 1.7), col: i % 7 === 0 ? 'white' : i % 11 === 0 ? 'mint' : 'gold', ph: i * 1.3,
      });
    }
    const sky = makeSky(333, opts.mode === 'short' ? 24 : 44);
    const sparks = opts.mode === 'short' ? 6 : 10;
    const render = (ts: number): void => {
      const iv = invAt(ts);
      ctx.clearRect(0, 0, W, H);
      stage.api.setBg(smooth(iv(0.95, 2.2)), smooth(iv(1.5, 2.5)) * 0.85);
      const rawP = iv(0.12, 1.82);
      const prog = 0.72 * rawP + 0.28 * smooth(rawP);
      svg.style.opacity = (smooth(iv(0.1, 0.32)) * (1 - 0.58 * smooth(iv(2.02, 2.65)))).toFixed(3);
      for (let g = 0; g < gps.length; g++) gps[g]!.style.strokeDashoffset = (1 - prog).toFixed(4);
      const seedA = 1 - iv(0.03, 0.32);
      if (seedA > 0) drawSeedMark(ctx, 150, 300, seedA, 1 + 0.3 * iv(0.03, 0.32), ts);
      drawBaseGlow(ctx, smooth(iv(1.4, 2.3)), ts);
      drawSky(ctx, sky, smooth(iv(0.9, 2.0)), ts, null);
      const fill = iv(1.12, 2.45) * 1.9;
      const tw = smooth(iv(2.2, 2.8));
      drawTree(ctx, TREE, { alpha: 1, twinkle: tw, reveal: (p) => clamp((fill - p.t * 0.86) / 0.32) });
      const dotFade = 1 - smooth(iv(1.9, 2.5));
      if (dotFade > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let j = 0; j < dots.length; j++) {
          const dq = dots[j]!;
          const rv = clamp((prog - dq.u * 0.94) / 0.055);
          if (rv <= 0) continue;
          const k = easeOutBack(rv, 2.4);
          drawDot(ctx, dq.col, dq.x, dq.y, dq.size * (0.5 + 0.5 * Math.min(1.15, k)), Math.min(1, rv) * dotFade * (0.82 + 0.18 * Math.sin(ts * 3 + dq.ph)));
        }
        ctx.restore();
      }
      const st = iv(1.98, 2.3);
      const pop = easeOutBack(st, 2.6);
      const sa = clamp(iv(1.98, 2.13));
      const fl = Math.sin(Math.PI * iv(1.96, 2.55));
      const raysP = iv(1.98, 2.42);
      const raysA = (1 - smooth(iv(2.2, 2.78))) * smooth(iv(1.98, 2.08));
      if (raysA > 0) drawRays(ctx, 150, 106, raysA * 0.9, raysP, 100, 14, ts * 0.22);
      if (fl > 0) drawFlash(ctx, 150, 106, fl * 0.9, 108);
      drawStar(ctx, 150, 106, 22 * pop * sa, sa, 0.85 + 0.15 * Math.sin(ts * 1.8) + 0.5 * fl, 0);
      drawStarSparks(ctx, 150, 106, 1, ts, sa, tw, sparks);
    };
    return { render };
  });
}
