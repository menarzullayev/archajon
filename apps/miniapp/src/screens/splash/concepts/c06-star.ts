// Concept 6 "Uchar yulduz": a shooting star stops at the top, rings out and lights the tree tier by tier.
import {
  TAU, W, H, clamp, drawBaseGlow, drawDot, drawFlash, drawRays, drawSeedMark, drawSky, drawStar, drawStarSparks,
  drawTree, easeOut, easeOutBack, invAt, lerp, makeSky, playAnimation, smooth, TREE, type PlayHandle, type PlayOpts,
} from '../runtime.ts';

const DUR = 2900;

export function play(host: HTMLElement, opts: PlayOpts): PlayHandle {
  return playAnimation(host, opts, DUR, (stage) => {
    const { ctx } = stage;
    const sky = makeSky(666, opts.mode === 'short' ? 24 : 44);
    const S = { x: 22, y: 262 };
    const E = { x: 150, y: 106 };
    const sparks = opts.mode === 'short' ? 6 : 10;
    const render = (ts: number): void => {
      const iv = invAt(ts);
      ctx.clearRect(0, 0, W, H);
      stage.api.setBg(smooth(iv(0.7, 1.8)), smooth(iv(1.2, 2.3)) * 0.85);
      const seedA = 1 - iv(0.02, 0.2);
      if (seedA > 0) drawSeedMark(ctx, 150, 300, seedA, 1 + 0.4 * iv(0.02, 0.2), ts);
      drawBaseGlow(ctx, smooth(iv(1.5, 2.2)), ts);
      drawSky(ctx, sky, smooth(iv(0.5, 1.4)), ts, null);
      const fly = clamp(iv(0.14, 1.0));
      const after = iv(1.0, 1.22);
      const headA = Math.min(1, fly * 12) * (1 - smooth(after));
      if (headA > 0.01) {
        const eu = 0.55 * fly + 0.45 * easeOut(fly);
        const nx = lerp(S.x, E.x, eu);
        const ny = lerp(S.y, E.y, eu) + Math.sin(Math.PI * eu) * 10;
        const dx = E.x - S.x;
        const dy = E.y - S.y;
        const LL = Math.hypot(dx, dy);
        const ux = dx / LL;
        const uy = dy / LL;
        const len = lerp(26, 98, easeOut(fly)) * (1 - smooth(after));
        const tx = nx - ux * len;
        const ty = ny - uy * len;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';
        const g = ctx.createLinearGradient(tx, ty, nx, ny);
        g.addColorStop(0, 'rgba(127,224,208,0)');
        g.addColorStop(0.45, 'rgba(253,187,65,.5)');
        g.addColorStop(0.86, 'rgba(255,240,200,.95)');
        g.addColorStop(1, 'rgba(255,255,255,1)');
        ctx.strokeStyle = g;
        ctx.lineWidth = 3.4;
        ctx.shadowColor = 'rgba(253,187,65,.9)';
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(nx, ny);
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(255,255,255,.9)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(lerp(tx, nx, 0.45), lerp(ty, ny, 0.45));
        ctx.lineTo(nx, ny);
        ctx.stroke();
        for (let i = 0; i < 8; i++) {
          const f = (i + 1) / 9;
          const jx = Math.sin(i * 12.3 + ts * 3) * 5;
          const jy = Math.cos(i * 7.7 + ts * 2.4) * 5;
          drawDot(ctx, i % 3 === 0 ? 'mint' : 'gold', tx + (nx - tx) * f + jx * -uy, ty + (ny - ty) * f + jy * ux, 8 - 4 * f, headA * (1 - f) * 0.75);
        }
        drawDot(ctx, 'gold', nx, ny, 38, headA * 0.9);
        drawDot(ctx, 'white', nx, ny, 13, headA);
        ctx.restore();
      }
      const ringP = iv(1.0, 1.56);
      if (ringP > 0 && ringP < 1) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let k = 0; k < 2; k++) {
          const rp = clamp(ringP * 1.25 - k * 0.22);
          if (rp <= 0 || rp >= 1) continue;
          ctx.strokeStyle = `rgba(255,222,150,${(1 - rp) * 0.5})`;
          ctx.lineWidth = 2.4 * (1 - rp) + 0.5;
          ctx.beginPath();
          ctx.arc(150, 106, 16 + rp * 92, 0, TAU);
          ctx.stroke();
        }
        ctx.restore();
      }
      const fl = Math.sin(Math.PI * iv(1.0, 1.52));
      const raysA = (1 - smooth(iv(1.26, 1.86))) * smooth(iv(1.0, 1.1));
      const raysP = iv(1.0, 1.46);
      if (raysA > 0) drawRays(ctx, 150, 106, raysA, raysP, 108, 14, ts * 0.3);
      if (fl > 0) drawFlash(ctx, 150, 106, fl * 0.95, 116);
      const tierDur = 0.125;
      const tw = smooth(iv(1.9, 2.6));
      drawTree(ctx, TREE, {
        alpha: 1, twinkle: tw,
        reveal: (p) => {
          const q = p.t * 6;
          const k = Math.floor(q);
          const fr = q - k;
          const raw = clamp((ts - (1.06 + k * tierDur + fr * 0.035)) / 0.36);
          return easeOutBack(raw, 1.15);
        },
      });
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let t6 = 0; t6 < 6; t6++) {
        const a = iv(1.06 + t6 * tierDur, 1.06 + t6 * tierDur + 0.44);
        if (a <= 0 || a >= 1) continue;
        const tt = (t6 + 0.5) / 6;
        const y = 130 + tt * 346;
        const hw = tt * 96;
        const bandA = Math.sin(Math.PI * a);
        drawDot(ctx, 'mint', 150, y, hw * 2.8 + 40, 0.24 * bandA);
        ctx.strokeStyle = `rgba(255,240,205,${0.55 * bandA})`;
        ctx.lineWidth = 1.4;
        ctx.shadowColor = 'rgba(253,187,65,.8)';
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.moveTo(150 - hw * 1.05, y);
        ctx.lineTo(150 + hw * 1.05, y);
        ctx.stroke();
        ctx.shadowBlur = 0;
        for (let jj = -3; jj <= 3; jj++) drawDot(ctx, jj % 2 ? 'gold' : 'white', 150 + jj * hw * 0.3, y, 10 * bandA + 3, 0.8 * bandA);
      }
      ctx.restore();
      const st = iv(0.99, 1.22);
      const pop = easeOutBack(st, 2.8) + (ts > 1 ? 0.1 * Math.exp(-(ts - 1) * 5) * Math.sin((ts - 1) * 19) : 0);
      const sa = clamp(iv(0.99, 1.08));
      drawStar(ctx, 150, 106, 22 * pop, sa, 0.85 + 0.15 * Math.sin(ts * 1.8) + 0.8 * fl, 0);
      drawStarSparks(ctx, 150, 106, 1, ts, clamp(iv(1.05, 1.5)), tw, sparks);
    };
    return { render };
  });
}
