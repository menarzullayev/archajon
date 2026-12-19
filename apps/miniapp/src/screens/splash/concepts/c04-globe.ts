// Concept 4 "Qor globusi": snow swirls inside the glass globe, settles and the tree grows out of it.
import {
  TAU, W, H, clamp, drawBaseGlow, drawDot, drawFlash, drawSeedMark, drawSky, drawStar, drawStarSparks, drawTree,
  easeInOut, easeOutBack, invAt, lerp, makeSky, mulberry32, playAnimation, smooth, TREE, type PlayHandle, type PlayOpts,
} from '../runtime.ts';

const DUR = 3100;

interface Snow { a0: number; rf: number; sp: number; size: number; ph: number; sx: number; sy: number; delay: number; alpha: number }

export function play(host: HTMLElement, opts: PlayOpts): PlayHandle {
  return playAnimation(host, opts, DUR, (stage) => {
    const { ctx } = stage;
    const glow = document.createElement('div');
    glow.className = 'sp-globe-glow';
    stage.fx.appendChild(glow);
    stage.over.innerHTML = '<div class="sp-globe-base"></div><div class="sp-globe"></div>';
    const base = stage.over.querySelector<HTMLDivElement>('.sp-globe-base')!;
    const glass = stage.over.querySelector<HTMLDivElement>('.sp-globe')!;
    const sky = makeSky(444, opts.mode === 'short' ? 18 : 30);
    const rnd = mulberry32(4404);
    const SNOW: Snow[] = [];
    const count = opts.mode === 'short' ? 32 : 56;
    for (let i = 0; i < count; i++) {
      const dx = (rnd() - 0.5) * 84;
      SNOW.push({
        a0: rnd() * TAU, rf: 0.18 + rnd() * 0.82, sp: 1.1 + rnd() * 1.8, size: 4.8 + rnd() * 4.6, ph: rnd() * TAU,
        sx: 150 + dx, sy: 352 + (1 - Math.abs(dx) / 42) * 22 + rnd() * 4, delay: rnd() * 0.12, alpha: 0.55 + 0.4 * rnd(),
      });
    }
    const sparks = opts.mode === 'short' ? 6 : 10;
    const render = (ts: number): void => {
      const iv = invAt(ts);
      ctx.clearRect(0, 0, W, H);
      stage.api.setBg(smooth(iv(1.0, 2.1)), smooth(iv(1.5, 2.5)) * 0.85);
      const gin = iv(0.05, 0.42);
      const gout = iv(1.25, 2.05);
      const gs = smooth(gout);
      glass.style.opacity = (smooth(gin) * (1 - gs)).toFixed(3);
      glass.style.transform = `scale(${(1 + 0.11 * gs).toFixed(4)}) translateY(${(-6 * gs).toFixed(2)}px)`;
      const bout = smooth(iv(1.25, 1.85));
      base.style.opacity = (smooth(gin) * (1 - bout)).toFixed(3);
      base.style.transform = `translateY(${(10 * bout).toFixed(2)}px)`;
      glow.style.opacity = (smooth(gin) * (0.75 + 0.25 * Math.sin((ts * TAU) / 1.2)) * (1 - smooth(iv(1.2, 2.0)))).toFixed(3);
      const seedA = 1 - iv(0.02, 0.3);
      if (seedA > 0) drawSeedMark(ctx, 150, 298, seedA, 1, ts);
      drawBaseGlow(ctx, smooth(iv(1.6, 2.3)), ts);
      drawSky(ctx, sky, smooth(iv(0.6, 1.9)), ts, null);
      const snowA = smooth(iv(0.14, 0.5)) * (1 - smooth(iv(1.8, 2.3)));
      if (snowA > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const settle = smooth(iv(0.8, 1.55));
        for (let j = 0; j < SNOW.length; j++) {
          const q = SNOW[j]!;
          const th = q.a0 + ts * q.sp * (1 + 1.3 * (1 - q.rf));
          const rad = Math.min(84, q.rf * 80 + 6 * Math.sin(ts * q.sp * 2 + q.ph));
          const wx = 150 + rad * Math.cos(th);
          const wy = 298 + rad * Math.sin(th) * 0.94;
          const e = smooth(clamp((settle - q.delay * 0.4) / 0.9));
          const x = lerp(wx, q.sx, e);
          const y = lerp(wy, q.sy, e) + Math.sin(Math.PI * e) * 7 * Math.sin(q.ph);
          drawDot(ctx, j % 4 === 0 ? 'mint' : 'white', x, y, q.size * (1 - 0.15 * e), snowA * q.alpha * lerp(0.75 + 0.25 * Math.sin(ts * 3 + q.ph), 0.9, e));
        }
        ctx.restore();
      }
      const ge = easeInOut(iv(1.2, 2.25));
      const s = lerp(0.44, 1, ge);
      const ay = lerp(216, 106, ge);
      const ta = smooth(iv(0.12, 0.5));
      const st = iv(0.18, 0.52);
      const pop = easeOutBack(st, 2.4);
      drawTree(ctx, TREE, { alpha: ta, s, px: 150, py: 106, ax: 150, ay, time: ts, twinkle: smooth(iv(1.8, 2.5)) });
      const fl = Math.sin(Math.PI * iv(1.22, 1.95));
      if (fl > 0) drawFlash(ctx, 150, lerp(220, 130, ge), fl * 0.4, 60 * lerp(0.7, 1, ge));
      const sGlow = 0.5 + 0.5 * smooth(iv(0.8, 1.5));
      drawStar(ctx, 150, ay, 22 * s, clamp(st * 2.2), sGlow + 0.15 * Math.sin(ts * 1.8) + 0.3 * fl, 0);
      drawStarSparks(ctx, 150, ay, s, ts, clamp(st * 2.2), smooth(iv(1.8, 2.4)), sparks);
      void pop;
    };
    return { render };
  });
}
