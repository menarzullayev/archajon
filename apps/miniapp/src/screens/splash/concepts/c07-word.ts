// Concept 7 "Oltin yozuv": the gold "Archajon" wordmark, a mini particle tree on its A, then the home tree.
import {
  MINI, W, H, clamp, drawBaseGlow, drawDot, drawFlash, drawSeedMark, drawSky, drawStar, drawStarSparks, drawTree,
  easeInOut, easeOut, easeOutBack, invAt, lerp, makeSky, playAnimation, smooth, TREE, type PlayHandle, type PlayOpts,
} from '../runtime.ts';

const DUR = 3200;

export function play(host: HTMLElement, opts: PlayOpts): PlayHandle {
  return playAnimation(host, opts, DUR, (stage) => {
    const { ctx } = stage;
    stage.over.innerHTML = `<div class="sp-word-wrap"><div class="sp-wordmark">Archajon</div><div class="sp-tagline">Do'stlaring seni qanchalik biladi?</div></div>`;
    const wrap = stage.over.querySelector<HTMLDivElement>('.sp-word-wrap')!;
    const word = stage.over.querySelector<HTMLDivElement>('.sp-wordmark')!;
    const tag = stage.over.querySelector<HTMLDivElement>('.sp-tagline')!;
    const mc = document.createElement('canvas').getContext('2d');
    let apexX = 50;
    if (mc) {
      const family = getComputedStyle(word).fontFamily || '"Nunito Variable", Nunito, system-ui, sans-serif';
      mc.font = `900 50px ${family}`;
      const spacing = mc as CanvasRenderingContext2D & { letterSpacing?: string };
      if ('letterSpacing' in mc) spacing.letterSpacing = '-1.5px';
      const fullW = mc.measureText('Archajon').width;
      const aW = mc.measureText('A').width;
      apexX = clamp(150 - fullW / 2 + aW / 2, 38, 80);
    }
    const sky = makeSky(777, opts.mode === 'short' ? 24 : 44);
    const sparks = opts.mode === 'short' ? 6 : 10;
    const render = (ts: number): void => {
      const iv = invAt(ts);
      ctx.clearRect(0, 0, W, H);
      stage.api.setBg(smooth(iv(1.2, 2.2)), smooth(iv(1.65, 2.6)) * 0.85);
      const seedA = 1 - iv(0.02, 0.22);
      if (seedA > 0) drawSeedMark(ctx, 150, 312, seedA, 1, ts);
      drawBaseGlow(ctx, smooth(iv(1.7, 2.4)), ts);
      drawSky(ctx, sky, smooth(iv(1.1, 2.0)), ts, null);
      const wi = iv(0.18, 0.72);
      const glide = easeInOut(iv(1.3, 2.12));
      const wy = 284 + 16 * (1 - easeOut(wi)) + glide * (526 - 284);
      wrap.style.transform = `translate3d(0,${wy.toFixed(2)}px,0)`;
      wrap.style.opacity = smooth(wi).toFixed(3);
      const shim = (ts * 0.72) % 1;
      const bx = lerp(118, -18, shim);
      word.style.backgroundPosition = `${bx.toFixed(1)}% 0`;
      const ti = iv(0.72, 1.15);
      tag.style.opacity = smooth(ti).toFixed(3);
      tag.style.transform = `translateY(${(8 * (1 - easeOut(ti))).toFixed(2)}px)`;
      const mA = smooth(iv(0.22, 0.62)) * (1 - smooth(iv(1.22, 1.52)));
      if (mA > 0.004) {
        const ms = easeOutBack(iv(0.22, 0.85), 2.2);
        const mStarY = wy - 24;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        drawDot(ctx, 'teal', apexX, mStarY + 20 * ms, 86 * ms, 0.28 * mA);
        ctx.restore();
        drawTree(ctx, MINI, { alpha: mA, s: ms, px: 0, py: 0, ax: apexX, ay: mStarY, time: ts, twinkle: 0.8, boost: 1.05 });
        drawStar(ctx, apexX, mStarY, 4.4 * ms, mA, 0.9, 0);
      }
      const grow = smooth(iv(1.32, 2.16));
      const sc = lerp(0.94, 1, easeOut(grow));
      const tw = smooth(iv(1.95, 2.6));
      const starY = 300 + (106 - 300) * sc;
      const st = iv(1.42, 1.78);
      const pop = easeOutBack(st, 2.2);
      const sa = clamp(iv(1.42, 1.95));
      const fl = Math.sin(Math.PI * iv(1.4, 2.0));
      drawTree(ctx, TREE, { alpha: grow, s: sc, px: 150, py: 300, ax: 150, ay: 300, time: ts, twinkle: tw });
      if (fl > 0) drawFlash(ctx, 150, starY, fl * 0.45, 76);
      drawStar(ctx, 150, starY, 22 * sc * pop, sa, 0.85 + 0.15 * Math.sin(ts * 1.8) + 0.35 * fl, 0);
      drawStarSparks(ctx, 150, starY, sc, ts, sa, tw, sparks);
    };
    return { render };
  });
}
