// Concept 9 "Do'stlar halqasi": 15 glass "?" balls appear in a ring around the star, then fly into the tree.
import {
  TAU, W, H, clamp, drawBaseGlow, drawDot, drawFlash, drawSeedMark, drawSky, drawStar, drawStarSparks, drawTree,
  easeInOutQuad, easeOut, easeOutBack, invAt, lerp, makeSky, playAnimation, smooth, TREE, type PlayHandle, type PlayOpts,
} from '../runtime.ts';

const DUR = 3100;

interface Slot { x: number; y: number; size: number }
interface Ball { el: HTMLDivElement; r: number; a: number; target: Slot; birth: number }

export function play(host: HTMLElement, opts: PlayOpts): PlayHandle {
  return playAnimation(host, opts, DUR, (stage) => {
    const { ctx } = stage;
    const C = { x: 150, y: 322 };
    const R = 106;
    const slots: Slot[] = [];
    const addSlot = (t: number, dx: number, size: number): void => {
      slots.push({ x: 150 + dx, y: 130 + t * 346 + 0.17 * Math.sqrt(Math.max(0, Math.pow(t * 96, 2) - dx * dx)), size });
    };
    [-24, 0, 24].forEach((dx) => addSlot(0.3, dx, 19));
    [-52, -26, 0, 26, 52].forEach((dx) => addSlot(0.56, dx, 21));
    [-80, -53.33, -26.67, 0, 26.67, 53.33, 80].forEach((dx) => addSlot(0.82, dx, 23));
    const balls: Ball[] = [];
    for (let r = 0; r < 15; r++) {
      const el = document.createElement('div');
      el.className = `sp-ball${r % 3 === 1 ? ' gold' : ''}`;
      el.textContent = '?';
      el.style.opacity = '0';
      stage.over.appendChild(el);
      balls.push({ el, r, a: -Math.PI / 2 + (r * TAU) / 15, target: slots[r === 14 ? 0 : r + 1]!, birth: 0.3 + r * 0.066 });
    }
    const sky = makeSky(999, opts.mode === 'short' ? 24 : 42);
    const ringPos = (b: Ball, rot: number): [number, number] => {
      const a = b.a + rot;
      return [C.x + Math.cos(a) * R, C.y + Math.sin(a) * R * 0.97];
    };
    const sparks = opts.mode === 'short' ? 6 : 10;
    const render = (ts: number): void => {
      const iv = invAt(ts);
      ctx.clearRect(0, 0, W, H);
      stage.api.setBg(smooth(iv(1.1, 2.2)), smooth(iv(1.6, 2.6)) * 0.85);
      const seedA = 1 - iv(0.02, 0.3);
      if (seedA > 0) drawSeedMark(ctx, 150, 322, seedA, 1, ts);
      drawBaseGlow(ctx, smooth(iv(1.8, 2.5)), ts);
      drawSky(ctx, sky, smooth(iv(0.8, 1.9)), ts, null);
      const sMove = easeInOutQuad(iv(1.3, 2.0));
      const starY = lerp(322, 106, sMove);
      const ringW = 1 - smooth(iv(1.3, 1.75));
      const pulse = 1 + 0.075 * Math.sin((ts * TAU) / 0.62) * ringW;
      const stIn = iv(0.06, 0.36);
      const sPop = easeOutBack(stIn, 2.5);
      const sA = clamp(iv(0.06, 0.22));
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      drawDot(ctx, 'gold', 150, 322, 150 * (0.85 + 0.15 * Math.sin((ts * TAU) / 0.62)), 0.28 * ringW * sA);
      drawDot(ctx, 'teal', 150, 322, 240, 0.16 * ringW * sA);
      ctx.restore();
      const grow = smooth(iv(1.62, 2.52));
      const sc = lerp(0.92, 1, easeOut(grow));
      const tw = smooth(iv(2.05, 2.65));
      drawTree(ctx, TREE, { alpha: grow, s: sc, px: 150, py: 300, ax: 150, ay: 300, time: ts, twinkle: tw });
      const fl = Math.sin(Math.PI * iv(1.95, 2.5));
      if (fl > 0) drawFlash(ctx, 150, starY, fl * 0.6, 88);
      drawStar(ctx, 150, starY, 26 * pulse * lerp(1, 0.85, sMove) * sPop, sA, 0.86 + 0.14 * Math.sin(ts * 1.9) + 0.4 * fl, 0);
      drawStarSparks(ctx, 150, starY, 1, ts, clamp(iv(2.0, 2.5)), tw, sparks);
      const rot = 0.1 * Math.min(ts, 1.3);
      for (let i = 0; i < balls.length; i++) {
        const b = balls[i]!;
        if (ts < b.birth) { b.el.style.opacity = '0'; continue; }
        const ap = iv(b.birth, b.birth + 0.3);
        const sc0 = easeOutBack(ap, 2.6);
        const al = smooth(iv(b.birth, b.birth + 0.16));
        const rp = ringPos(b, rot);
        const compRaw = iv(1.3 + b.r * 0.014, 1.3 + b.r * 0.014 + 0.95);
        const e = easeInOutQuad(compRaw);
        const sx = ringPos(b, 0.13)[0];
        const sy = ringPos(b, 0.13)[1];
        const x = lerp(sx, b.target.x, e);
        const y = lerp(sy, b.target.y, e) - 13 * Math.sin(Math.PI * e);
        const scf = lerp(1, b.target.size / 26, e);
        const bob = 1 + 0.025 * Math.sin(ts * 2.2 + i * 1.7) * e;
        const useRing = compRaw <= 0;
        const fx2 = useRing ? rp[0] : x;
        const fy2 = useRing ? rp[1] : y;
        b.el.style.opacity = al.toFixed(3);
        b.el.style.transform = `translate3d(${fx2.toFixed(2)}px,${fy2.toFixed(2)}px,0) translate(-50%,-50%) scale(${(sc0 * scf * bob * (1 + 0.025 * Math.sin(ts * 3 + i) * (1 - e))).toFixed(4)})`;
      }
    };
    return { render };
  });
}
