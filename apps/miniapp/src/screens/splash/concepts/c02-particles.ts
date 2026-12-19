// Concept 2 "Zarralar yig'iladi": hundreds of particles gather from the edges into the tree, then the star pops.
import {
  H, RGB, TAU, W, clamp, drawBaseGlow, drawDot, drawFlash, drawRays, drawSeedMark, drawSky, drawStar, drawStarSparks,
  easeOut, easeOutBack, invAt, makeSky, mulberry32, playAnimation, smooth, TREE, type PlayHandle, type PlayOpts, type TreeP,
} from '../runtime.ts';

const DUR = 3000;

interface Flight {
  p: TreeP; sx: number; sy: number; cx: number; cy: number; delay: number; dur: number;
}

export function play(host: HTMLElement, opts: PlayOpts): PlayHandle {
  return playAnimation(host, opts, DUR, (stage) => {
    const { ctx } = stage;
    const sky = makeSky(222, opts.mode === 'short' ? 24 : 44);
    const pts = TREE;
    const rnd = mulberry32(2202);
    const M: Flight[] = pts.map((p) => {
      let dx0 = p.x - 150;
      let dy0 = p.y - 300;
      let dx = dx0;
      let dy = dy0;
      const L = Math.hypot(dx, dy) || 1;
      dx /= L;
      dy /= L;
      const tx = dx > 0 ? (W + 34 - p.x) / dx : dx < 0 ? (-34 - p.x) / dx : 9999;
      const ty = dy > 0 ? (H + 34 - p.y) / dy : dy < 0 ? (-34 - p.y) / dy : 9999;
      const dist = Math.min(Math.abs(tx), Math.abs(ty));
      let sx = p.x + dx * dist;
      let sy = p.y + dy * dist;
      if (rnd() < 0.3) {
        const e = Math.floor(rnd() * 4);
        if (e === 0) { sx = -30; sy = rnd() * H; } else if (e === 1) { sx = W + 30; sy = rnd() * H; } else if (e === 2) { sx = rnd() * W; sy = -30; } else { sx = rnd() * W; sy = H + 30; }
      }
      const mx = (sx + p.x) / 2;
      const my = (sy + p.y) / 2;
      const sw = (rnd() - 0.5) * 190;
      return { p, sx, sy, cx: mx + -dy * sw, cy: my + dx * sw - 18, delay: rnd() * 0.52, dur: 1.42 + rnd() * 0.34 };
    });
    const pos = (m: Flight, u: number): [number, number] => {
      const a = 1 - u;
      return [a * a * m.sx + 2 * a * u * m.cx + u * u * m.p.x, a * a * m.sy + 2 * a * u * m.cy + u * u * m.p.y];
    };
    const sparks = opts.mode === 'short' ? 6 : 10;
    const render = (ts: number): void => {
      const iv = invAt(ts);
      ctx.clearRect(0, 0, W, H);
      stage.api.setBg(smooth(iv(0.5, 1.95)), smooth(iv(1.1, 2.3)) * 0.85);
      drawBaseGlow(ctx, smooth(iv(1.5, 2.3)), ts);
      drawSky(ctx, sky, smooth(iv(0.55, 1.8)), ts, null);
      const seedA = 1 - iv(0.06, 0.48);
      if (seedA > 0) drawSeedMark(ctx, 150, 300, seedA, 1 + 0.35 * iv(0.06, 0.48), ts);
      const tw = smooth(iv(2.2, 2.8));
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      for (let i = 0; i < M.length; i++) {
        const m = M[i]!;
        const p = m.p;
        const raw = (ts - m.delay) / m.dur;
        if (raw <= 0) continue;
        const u = easeOut(clamp(raw));
        const cur = pos(m, u);
        const fade = Math.min(1, raw * 7);
        const trailA = 1 - smooth(iv(0.8, 1));
        if (u > 0.015 && trailA > 0.01) {
          const pv = pos(m, Math.max(0, u - 0.06));
          ctx.globalAlpha = Math.min(0.6, (0.22 + (1 - u) * 0.5) * trailA * fade * p.alpha);
          ctx.strokeStyle = `rgba(${RGB[p.col]},1)`;
          ctx.lineWidth = 1.1 + (1 - u) * 1.1;
          ctx.beginPath();
          ctx.moveTo(pv[0], pv[1]);
          ctx.lineTo(cur[0], cur[1]);
          ctx.stroke();
        }
        const twk = 1 - tw * (1 - (0.72 + 0.28 * Math.sin(ts * p.sp + p.ph)));
        drawDot(ctx, p.col, cur[0], cur[1], p.size * (1 + (1 - u) * 0.35), clamp(fade * p.alpha * (1 + (1 - u) * 0.2) * twk));
      }
      ctx.restore();
      const st = iv(2.02, 2.26);
      const sa = clamp(st * 2.2);
      const pop = easeOutBack(st, 2.6);
      const fl = Math.sin(Math.PI * iv(2.0, 2.62));
      const raysP = iv(2.0, 2.46);
      const raysA = (1 - smooth(iv(2.24, 2.82))) * smooth(iv(2.0, 2.1));
      if (raysA > 0) drawRays(ctx, 150, 106, raysA * 0.95, raysP, 104, 14, ts * 0.25);
      if (fl > 0) drawFlash(ctx, 150, 106, fl * 0.95, 112);
      drawStar(ctx, 150, 106, 22 * pop * sa, sa, 0.85 + 0.15 * Math.sin(ts * 1.8) + 0.6 * fl, 0);
      drawStarSparks(ctx, 150, 106, 1, ts, smooth(iv(2.2, 2.75)), tw, sparks);
    };
    return { render };
  });
}
