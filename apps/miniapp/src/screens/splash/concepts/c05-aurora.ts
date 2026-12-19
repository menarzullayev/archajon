// Concept 5 "Aurora tong": aurora ribbons sweep in, then the tree rises from the bottom as a light band.
import {
  W, H, clamp, drawBaseGlow, drawDot, drawFlash, drawRays, drawSeedMark, drawSky, drawStar, drawStarSparks, drawTree,
  easeOut, easeOutBack, easeOutQuart, invAt, lerp, makeSky, playAnimation, smooth, TREE, type PlayHandle, type PlayOpts,
} from '../runtime.ts';

const DUR = 3000;

export function play(host: HTMLElement, opts: PlayOpts): PlayHandle {
  return playAnimation(host, opts, DUR, (stage) => {
    const { ctx } = stage;
    stage.fx.insertAdjacentHTML('beforeend', `<svg class="sp-ribsvg" viewBox="0 0 300 650" aria-hidden="true">`
      + `<defs>`
      + `<linearGradient id="sp5a" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#7fe0d0" stop-opacity="0"/><stop offset=".22" stop-color="#7fe0d0" stop-opacity=".9"/><stop offset=".48" stop-color="#c0ffe2" stop-opacity=".82"/><stop offset=".72" stop-color="#7fe0d0" stop-opacity=".46"/><stop offset="1" stop-color="#7fe0d0" stop-opacity="0"/></linearGradient>`
      + `<linearGradient id="sp5b" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#74ffbe" stop-opacity="0"/><stop offset=".25" stop-color="#74ffbe" stop-opacity=".66"/><stop offset=".5" stop-color="#7fe0d0" stop-opacity=".54"/><stop offset=".76" stop-color="#a088ff" stop-opacity=".72"/><stop offset="1" stop-color="#a088ff" stop-opacity="0"/></linearGradient>`
      + `<linearGradient id="sp5c" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#a088ff" stop-opacity="0"/><stop offset=".3" stop-color="#a088ff" stop-opacity=".74"/><stop offset=".56" stop-color="#7fc4ff" stop-opacity=".56"/><stop offset=".8" stop-color="#7fe0d0" stop-opacity=".42"/><stop offset="1" stop-color="#7fe0d0" stop-opacity="0"/></linearGradient>`
      + `<filter id="sp5blur" x="-30%" y="-80%" width="160%" height="260%"><feGaussianBlur stdDeviation="6.5"/></filter>`
      + `</defs>`
      + `<g fill="none" stroke-linecap="round" filter="url(#sp5blur)">`
      + `<path class="sp-rpath" d="M-34 152 C 28 92, 88 178, 150 122 S 262 86, 334 134" stroke="url(#sp5a)" stroke-width="25"/>`
      + `<path class="sp-rpath" d="M-40 212 C 28 164, 92 240, 156 186 S 268 150, 342 194" stroke="url(#sp5b)" stroke-width="23"/>`
      + `<path class="sp-rpath" d="M-34 266 C 38 224, 102 290, 170 240 S 280 214, 342 252" stroke="url(#sp5c)" stroke-width="19"/>`
      + `<path class="sp-rpath" d="M-34 104 C 46 60, 110 120, 180 76 S 280 52, 342 88" stroke="url(#sp5c)" stroke-width="15" opacity=".8"/>`
      + `</g></svg>`);
    const svg = stage.fx.querySelector<SVGSVGElement>('.sp-ribsvg')!;
    const paths = Array.from(stage.fx.querySelectorAll<SVGPathElement>('.sp-rpath'));
    const sky = makeSky(555, opts.mode === 'short' ? 26 : 46);
    const R0 = [-9, 7, -6, 10];
    const R1 = [-3, 2, 0, 4];
    const sparks = opts.mode === 'short' ? 6 : 10;
    const render = (ts: number): void => {
      const iv = invAt(ts);
      ctx.clearRect(0, 0, W, H);
      stage.api.setBg(smooth(iv(0.8, 2.0)), smooth(iv(1.5, 2.55)) * 0.82);
      const inA = smooth(iv(0.12, 0.55));
      const sweep = easeOutQuart(iv(0.15, 2.15));
      svg.style.opacity = (inA * (1 - 0.78 * smooth(iv(2.0, 2.6)))).toFixed(3);
      for (let k = 0; k < paths.length; k++) {
        const e = clamp(sweep * 1.08 - k * 0.06);
        const x = lerp(-118 + k * 10, 4 - k * 6, e) + Math.sin(ts * 0.8 + k * 1.4) * 7;
        const y = lerp(16, -6, e) + Math.sin(ts * 1.1 + k * 1.3) * 7;
        const rot = lerp(R0[k]!, R1[k]!, e) + Math.sin(ts * 0.6 + k) * 1.6;
        const sy = 0.62 + 0.34 * Math.sin(ts * 1.25 + k * 1.7 + 0.6);
        paths[k]!.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0) rotate(${rot.toFixed(2)}deg) scaleY(${sy.toFixed(3)})`;
        paths[k]!.style.opacity = (0.72 + 0.28 * Math.sin(ts * 0.9 + k * 2.1 + 0.3)).toFixed(3);
      }
      const seedA = 1 - iv(0.03, 0.4);
      if (seedA > 0) drawSeedMark(ctx, 150, 300, seedA, 1 + 0.35 * iv(0.03, 0.4), ts);
      drawBaseGlow(ctx, smooth(iv(1.6, 2.3)), ts);
      drawSky(ctx, sky, 1, ts, (_st, i) => easeOut(clamp((ts - 0.34 - i * 0.012) / 0.55)));
      const fr = iv(1.25, 2.36);
      const fill = smooth(fr) * 1.15;
      const tw = smooth(iv(1.95, 2.6));
      const t0 = 1 - fill * 1.15;
      if (t0 > 0 && t0 < 1) {
        const yE = 130 + t0 * 346;
        const a = Math.sin(Math.PI * clamp(fr)) * 0.6;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        drawDot(ctx, 'teal', 150, yE, t0 * 96 * 2.4 + 50, 0.22 * a);
        ctx.strokeStyle = `rgba(230,255,249,${0.42 * a})`;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(150 - t0 * 96 * 1.02, yE);
        ctx.lineTo(150 + t0 * 96 * 1.02, yE);
        ctx.stroke();
        ctx.restore();
      }
      drawTree(ctx, TREE, { alpha: 1, twinkle: tw, reveal: (p) => clamp((p.t - t0) / 0.12) });
      const st = iv(1.98, 2.3);
      const pop = easeOutBack(st, 2.4);
      const sa = clamp(iv(1.98, 2.14));
      const fl = Math.sin(Math.PI * iv(1.96, 2.52));
      const raysA = (1 - smooth(iv(2.2, 2.74))) * smooth(iv(1.98, 2.08));
      const raysP = iv(1.98, 2.42);
      if (raysA > 0) drawRays(ctx, 150, 106, raysA * 0.8, raysP, 96, 14, ts * 0.2);
      if (fl > 0) drawFlash(ctx, 150, 106, fl * 0.8, 104);
      drawStar(ctx, 150, 106, 22 * pop * sa, sa, 0.85 + 0.15 * Math.sin(ts * 1.8) + 0.45 * fl, 0);
      drawStarSparks(ctx, 150, 106, 1, ts, sa, tw, sparks);
    };
    return { render };
  });
}
