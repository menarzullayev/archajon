// Concept 10 "Sharlar orbitasi": 15 glass/gold orbs orbit the star on three dotted rings, then land on the tree.
import {
  TAU, W, H, clamp, drawBaseGlow, drawDot, drawFlash, drawSeedMark, drawSky, drawStar, drawStarSparks, drawTree,
  easeInOutQuad, easeOut, invAt, lerp, makeSky, mulberry32, playAnimation, smooth, TREE, type PlayHandle, type PlayOpts,
} from '../runtime.ts';

const DUR = 3100;

interface Slot { x: number; y: number; size: number }
interface Ring { rx: number; ry: number; rot: number; w: number }
interface Orb { el: HTMLDivElement; i: number; ring: number; a0: number; target: Slot }

export function play(host: HTMLElement, opts: PlayOpts): PlayHandle {
  return playAnimation(host, opts, DUR, (stage) => {
    const { ctx } = stage;
    const C = { x: 150, y: 312 };
    const slots: Slot[] = [];
    const addSlot = (t: number, dx: number, size: number): void => {
      slots.push({ x: 150 + dx, y: 130 + t * 346 + 0.17 * Math.sqrt(Math.max(0, Math.pow(t * 96, 2) - dx * dx)), size });
    };
    [-24, 0, 24].forEach((dx) => addSlot(0.3, dx, 19));
    [-52, -26, 0, 26, 52].forEach((dx) => addSlot(0.56, dx, 21));
    [-80, -53.33, -26.67, 0, 26.67, 53.33, 80].forEach((dx) => addSlot(0.82, dx, 23));
    const RINGS: Ring[] = [
      { rx: 114, ry: 30, rot: -0.34, w: 2.5 },
      { rx: 98, ry: 24, rot: 0.46, w: -2.05 },
      { rx: 78, ry: 19, rot: -0.06, w: 2.95 },
    ];
    const orbs: Orb[] = [];
    const rnd = mulberry32(1010);
    for (let i = 0; i < 15; i++) {
      const el = document.createElement('div');
      el.className = `sp-orb${i % 3 === 1 || i === 14 ? ' gold' : ''}`;
      el.style.opacity = '0';
      stage.over.appendChild(el);
      const ring = i % 3;
      const k = Math.floor(i / 3);
      orbs.push({ el, i, ring, a0: (k * TAU) / 5 + ring * 1.15 + rnd() * 0.35, target: slots[i]! });
    }
    const sky = makeSky(1010, opts.mode === 'short' ? 24 : 44);
    const FROZEN = 1.18;
    const orbitPos = (o: Orb, ts: number): { x: number; y: number; z: number } => {
      const rg = RINGS[o.ring]!;
      const tc = Math.min(ts, FROZEN);
      const ang = o.a0 + rg.w * (tc - (0.34 * tc * tc) / FROZEN);
      const lx = rg.rx * Math.cos(ang);
      const ly = rg.ry * Math.sin(ang);
      const cs = Math.cos(rg.rot);
      const sn = Math.sin(rg.rot);
      return { x: C.x + lx * cs - ly * sn, y: C.y + lx * sn + ly * cs, z: Math.sin(ang) };
    };
    const sparks = opts.mode === 'short' ? 6 : 10;
    const render = (ts: number): void => {
      const iv = invAt(ts);
      ctx.clearRect(0, 0, W, H);
      stage.api.setBg(smooth(iv(1.05, 2.1)), smooth(iv(1.45, 2.4)) * 0.85);
      const seedA = 1 - iv(0.02, 0.3);
      if (seedA > 0) drawSeedMark(ctx, 150, 312, seedA, 1, ts);
      drawBaseGlow(ctx, smooth(iv(1.7, 2.4)), ts);
      drawSky(ctx, sky, smooth(iv(0.8, 1.9)), ts, null);
      const pathA = smooth(iv(0.1, 0.5)) * (1 - smooth(iv(1.1, 1.6)));
      if (pathA > 0.004) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.setLineDash([2, 5]);
        for (let rr = 0; rr < 3; rr++) {
          const rg = RINGS[rr]!;
          ctx.save();
          ctx.translate(C.x, C.y);
          ctx.rotate(rg.rot);
          ctx.strokeStyle = `rgba(${rr === 1 ? '253,187,65' : '127,224,208'},${0.38 * pathA})`;
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.ellipse(0, 0, rg.rx, rg.ry, 0, 0, TAU);
          ctx.stroke();
          ctx.restore();
        }
        ctx.restore();
      }
      const sMove = easeInOutQuad(iv(1.18, 1.88));
      const starY = lerp(312, 106, sMove);
      const pulse = 1 + 0.1 * Math.sin((ts * TAU) / 0.55) * (1 - smooth(iv(1.18, 1.52)));
      const cA = clamp(iv(0.08, 0.3));
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      drawDot(ctx, 'gold', C.x, C.y, 120 * (0.85 + 0.15 * Math.sin((ts * TAU) / 0.55)), 0.3 * pathA + cA * 0.1);
      ctx.restore();
      const grow = smooth(iv(1.4, 2.3));
      const sc = lerp(0.92, 1, easeOut(grow));
      const tw = smooth(iv(1.85, 2.45));
      drawTree(ctx, TREE, { alpha: grow, s: sc, px: 150, py: 300, ax: 150, ay: 300, time: ts, twinkle: tw });
      const fl = Math.sin(Math.PI * iv(1.85, 2.36));
      if (fl > 0) drawFlash(ctx, 150, starY, fl * 0.65, 92);
      drawStar(ctx, 150, starY, lerp(10.5, 22, sMove) * pulse, Math.max(cA, clamp(iv(1.18, 1.36))), 0.85 + 0.15 * Math.sin(ts * 1.9) + 0.45 * fl, 0);
      drawStarSparks(ctx, 150, starY, 1, ts, clamp(iv(1.88, 2.4)), tw, sparks);
      for (let j = 0; j < orbs.length; j++) {
        const o = orbs[j]!;
        const appear = smooth(iv(0.08 + o.i * 0.012, 0.34 + o.i * 0.012));
        if (appear <= 0) { o.el.style.opacity = '0'; continue; }
        const fz = orbitPos(o, FROZEN);
        const dStart = 1.18 + o.i * 0.03;
        const e = easeInOutQuad(iv(dStart, dStart + 0.58));
        let x: number;
        let y: number;
        let scaleF: number;
        let op: number;
        const sc0 = 0.72 + 0.38 * (fz.z * 0.5 + 0.5);
        const op0 = 0.58 + 0.42 * (fz.z * 0.5 + 0.5);
        if (e <= 0) {
          const q = orbitPos(o, ts);
          x = q.x;
          y = q.y;
          scaleF = 0.72 + 0.38 * (q.z * 0.5 + 0.5);
          op = op0;
          o.el.style.zIndex = String(50 + Math.round(q.z * 30));
        } else if (e >= 1) {
          x = o.target.x;
          y = o.target.y + 1.2 * Math.sin(ts * 2.2 + o.i * 1.7);
          scaleF = o.target.size / 24;
          op = 1;
          o.el.style.zIndex = '60';
        } else {
          const sx = fz.x;
          const sy = fz.y;
          const tx = o.target.x;
          const ty = o.target.y;
          const mx = (sx + tx) / 2;
          const my = (sy + ty) / 2;
          const dirx = tx >= sx ? 1 : -1;
          const cx = mx + dirx * 16;
          const cy = my - 38;
          const a = 1 - e;
          x = a * a * sx + 2 * a * e * cx + e * e * tx;
          y = a * a * sy + 2 * a * e * cy + e * e * ty;
          scaleF = lerp(sc0, o.target.size / 24, e);
          op = lerp(op0, 1, e);
          o.el.style.zIndex = '60';
        }
        const bob = 1 + 0.022 * Math.sin(ts * 2.1 + o.i * 1.3) * (e >= 1 ? 1 : 0);
        o.el.style.opacity = (appear * op).toFixed(3);
        o.el.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0) translate(-50%,-50%) scale(${(appear * scaleF * bob).toFixed(4)})`;
      }
    };
    return { render };
  });
}
