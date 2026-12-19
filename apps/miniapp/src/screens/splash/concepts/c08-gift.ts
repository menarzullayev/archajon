// Concept 8 "Sovg'a ochiladi": the gift box opens, light and sparks burst out and the tree rises from it.
import {
  TAU, W, H, clamp, drawBaseGlow, drawDot, drawFlash, drawRays, drawSeedMark, drawSky, drawStar, drawStarSparks,
  drawTree, easeInOut, easeOut, easeOutBack, easeOutCubic, invAt, lerp, makeSky, mulberry32, playAnimation, smooth,
  TREE, type ColName, type PlayHandle, type PlayOpts,
} from '../runtime.ts';

const DUR = 3000;

interface GiftSpark { ang: number; sp: number; life: number; delay: number; size: number; col: ColName }

export function play(host: HTMLElement, opts: PlayOpts): PlayHandle {
  return playAnimation(host, opts, DUR, (stage) => {
    const { ctx } = stage;
    stage.over.innerHTML = '<div class="sp-gift"><div class="sp-gift-body"><div class="sp-rib-v"></div><div class="sp-rib-h"></div></div><div class="sp-gift-lid"><div class="sp-bow"><i></i><i></i><b></b></div></div></div>';
    const gift = stage.over.querySelector<HTMLDivElement>('.sp-gift')!;
    const lid = stage.over.querySelector<HTMLDivElement>('.sp-gift-lid')!;
    const sky = makeSky(888, opts.mode === 'short' ? 24 : 44);
    const rnd = mulberry32(8808);
    const SP: GiftSpark[] = [];
    const count = opts.mode === 'short' ? 20 : 34;
    for (let i = 0; i < count; i++) {
      SP.push({
        ang: -Math.PI / 2 + (rnd() - 0.5) * 2.5, sp: 70 + rnd() * 160, life: 0.75 + rnd() * 0.65,
        delay: 0.55 + rnd() * 0.22, size: 6 + rnd() * 7,
        col: i % 4 === 0 ? 'white' : i % 3 === 0 ? 'mint' : i % 5 === 0 ? 'teal' : 'gold',
      });
    }
    const sparks = opts.mode === 'short' ? 6 : 10;
    const render = (ts: number): void => {
      const iv = invAt(ts);
      ctx.clearRect(0, 0, W, H);
      stage.api.setBg(smooth(iv(0.55, 1.7)), smooth(iv(1.0, 2.2)) * 0.85);
      const seedA = 1 - iv(0.03, 0.3);
      if (seedA > 0) drawSeedMark(ctx, 150, 300, seedA, 1, ts);
      drawBaseGlow(ctx, smooth(iv(1.8, 2.4)), ts);
      drawSky(ctx, sky, smooth(iv(0.5, 1.6)), ts, null);
      const bp = easeOutCubic(iv(0.55, 1.06));
      const bA = 1 - smooth(iv(1.12, 1.82));
      if (bA > 0.004) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const ox = 150;
        const oy = 392;
        const n = 11;
        for (let k = 0; k < n; k++) {
          const ang = -Math.PI / 2 + (k / (n - 1) - 0.5) * 2.25;
          const w = 0.026 + (0.022 * ((k * 7) % 3)) / 2;
          const len = (142 + ((k * 5) % 3) * 44) * bp;
          const x1 = ox + Math.cos(ang - w) * len;
          const y1 = oy + Math.sin(ang - w) * len;
          const x2 = ox + Math.cos(ang + w) * len;
          const y2 = oy + Math.sin(ang + w) * len;
          const g = ctx.createLinearGradient(ox, oy, ox + Math.cos(ang) * len, oy + Math.sin(ang) * len);
          g.addColorStop(0, `rgba(255,246,214,${0.52 * bA})`);
          g.addColorStop(0.5, `rgba(255,210,122,${0.22 * bA})`);
          g.addColorStop(1, 'rgba(253,187,65,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.moveTo(ox, oy);
          ctx.lineTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.closePath();
          ctx.fill();
        }
        drawDot(ctx, 'gold', ox, oy - 6, 150 * bp, 0.55 * bA);
        drawDot(ctx, 'white', ox, oy - 10, 60 * bp, 0.5 * bA);
        ctx.restore();
      }
      const riseE = easeInOut(iv(0.72, 2.08));
      const s = lerp(0.12, 1, riseE);
      const ay = lerp(382, 106, riseE);
      const ta = smooth(iv(0.72, 0.92));
      drawTree(ctx, TREE, { alpha: ta, s, px: 150, py: 106, ax: 150, ay, time: ts, twinkle: smooth(iv(1.95, 2.6)) });
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let j = 0; j < SP.length; j++) {
        const q = SP[j]!;
        const e = clamp((ts - q.delay) / q.life);
        if (e <= 0 || e >= 1) continue;
        const ee = easeOut(e);
        const x = 150 + Math.cos(q.ang) * q.sp * ee;
        const y = 392 + Math.sin(q.ang) * q.sp * ee + 120 * e * e;
        drawDot(ctx, q.col, x, y, q.size * (1 - 0.35 * e), Math.sin(Math.PI * Math.min(1, e * 1.05)) * (1 - e * 0.5));
      }
      ctx.restore();
      const st = iv(1.42, 1.8);
      const pop = easeOutBack(st, 2.3);
      const sa = clamp(iv(1.42, 1.68));
      const fl = Math.sin(Math.PI * iv(1.42, 2.02));
      const raysA = (1 - smooth(iv(1.72, 2.3))) * smooth(iv(1.42, 1.52));
      const raysP = iv(1.42, 1.94);
      if (raysA > 0) drawRays(ctx, 150, ay, raysA * 0.85, raysP, 98 * s, 14, ts * 0.24);
      if (fl > 0) drawFlash(ctx, 150, ay, fl * 0.38, 72 * s);
      drawStar(ctx, 150, ay, 22 * s * pop, sa, 0.85 + 0.15 * Math.sin(ts * 1.8) + 0.4 * fl, 0);
      drawStarSparks(ctx, 150, ay, s, ts, sa, smooth(iv(1.9, 2.5)), sparks);
      const gin = smooth(iv(0.05, 0.42));
      const wig = 1 + 0.012 * Math.sin((ts * TAU) / 0.62) * (1 - iv(0.5, 0.62));
      const popL = easeOutBack(iv(0.52, 0.72), 2.4);
      const fly = iv(0.72, 1.2);
      const ly = -28 * popL - 150 * fly + 8 * fly * fly;
      const lx = 38 * fly * fly;
      const lr = -8 * popL + 46 * fly;
      lid.style.transform = `translate3d(${lx.toFixed(2)}px,${ly.toFixed(2)}px,0) rotate(${lr.toFixed(2)}deg) scale(${(1 + 0.08 * fly).toFixed(3)})`;
      lid.style.opacity = (1 - smooth(iv(0.92, 1.2))).toFixed(3);
      const bout = smooth(iv(1.38, 1.95));
      const gscale = lerp(0.72, 1, easeOutBack(iv(0.05, 0.45), 1.8)) * wig * (1 + 0.03 * bout);
      gift.style.opacity = (gin * (1 - bout)).toFixed(3);
      gift.style.transform = `translate3d(0,${(12 * (1 - gin) + 14 * bout).toFixed(2)}px,0) scale(${gscale.toFixed(4)})`;
    };
    return { render };
  });
}
