// Shared canvas/SVG engine for the 10 splash concepts, ported from the approved prototype
// (18-splash.html): same 300x650 logical stage, same seeded models, same keyframes and final night scene.
import './splash.css';

export const W = 300;
export const H = 650;
export const TAU = Math.PI * 2;

export const clamp = (v: number, a = 0, b = 1): number => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (t: number): number => {
  const c = clamp(t);
  return c * c * (3 - 2 * c);
};
export const easeOut = (t: number): number => 1 - Math.pow(1 - clamp(t), 3);
export const easeOutCubic = easeOut;
export const easeOutQuart = (t: number): number => 1 - Math.pow(1 - clamp(t), 4);
export const easeInQuad = (t: number): number => {
  const c = clamp(t);
  return c * c;
};
export const easeInOut = (t: number): number => {
  const c = clamp(t);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
};
export const easeInOutQuad = (t: number): number => {
  const c = clamp(t);
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
};
export const easeOutBack = (t: number, s = 1.70158): number => {
  const c = clamp(t);
  return 1 + (s + 1) * Math.pow(c - 1, 3) + s * Math.pow(c - 1, 2);
};

export function mulberry32(a: number): () => number {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type ColName = 'teal' | 'mint' | 'gold' | 'amber' | 'white' | 'violet';

const COL: Record<ColName, [string, string, string]> = {
  teal: ['#e6fff9', '#7fe0d0', '127,224,208'],
  mint: ['#ffffff', '#a9f2e4', '150,240,225'],
  gold: ['#fff6d8', '#ffd27a', '253,187,65'],
  amber: ['#ffd98a', '#fdbb41', '253,170,40'],
  white: ['#ffffff', '#e6fff9', '200,245,240'],
  violet: ['#f4ecff', '#b9a6ff', '160,140,255'],
};

export const RGB: Record<ColName, string> = {
  teal: '127,224,208',
  mint: '174,243,230',
  gold: '253,187,65',
  amber: '253,187,65',
  white: '230,255,249',
  violet: '170,150,255',
};

let SPR: Record<ColName, HTMLCanvasElement> | null = null;
function sprites(): Record<ColName, HTMLCanvasElement> {
  if (SPR) return SPR;
  const out = {} as Record<ColName, HTMLCanvasElement>;
  for (const k of Object.keys(COL) as ColName[]) {
    const [c1, c2, rgb] = COL[k];
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d');
    if (!x) throw new Error('2d canvas unavailable');
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.1, c1);
    g.addColorStop(0.24, c2);
    g.addColorStop(0.44, `rgba(${rgb},.48)`);
    g.addColorStop(0.7, `rgba(${rgb},.14)`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    x.fillStyle = g;
    x.fillRect(0, 0, 64, 64);
    out[k] = c;
  }
  SPR = out;
  return out;
}

export function drawDot(ctx: CanvasRenderingContext2D, col: ColName, x: number, y: number, size: number, alpha: number): void {
  if (alpha <= 0.004 || size <= 0) return;
  ctx.globalAlpha = alpha > 1 ? 1 : alpha;
  const s = sprites();
  ctx.drawImage(s[col] || s.white, x - size * 0.5, y - size * 0.5, size, size);
}

export interface SkyP {
  x: number; y: number; size: number; ph: number; sp: number; base: number; col: ColName; big: boolean;
}

export function makeSky(seed: number, n: number): SkyP[] {
  const r = mulberry32(seed);
  const a: SkyP[] = [];
  for (let i = 0; i < n; i++) {
    const x = 10 + r() * 280;
    const y = 10 + Math.pow(r(), 0.85) * 470;
    const col: ColName = r() < 0.2 ? 'gold' : r() < 0.45 ? 'mint' : r() < 0.7 ? 'white' : 'teal';
    const big = r() < 0.1;
    a.push({ x, y, size: big ? 7 + r() * 4 : 3 + r() * 4.2, ph: r() * TAU, sp: 0.5 + r() * 1.5, base: (big ? 0.75 : 0.28) + r() * 0.38, col, big });
  }
  return a;
}

export function drawSky(
  ctx: CanvasRenderingContext2D,
  sky: SkyP[],
  alpha: number,
  time: number,
  reveal: ((s: SkyP, i: number) => number) | null,
): void {
  if (alpha <= 0.003) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < sky.length; i++) {
    const s = sky[i]!;
    let k = alpha;
    if (reveal) {
      k *= reveal(s, i);
      if (k <= 0.004) continue;
    }
    const tw = 0.5 + 0.5 * Math.sin(time * s.sp + s.ph);
    const a = k * s.base * (0.55 + 0.45 * tw);
    drawDot(ctx, s.col, s.x, s.y, s.size * (0.9 + 0.12 * tw), a);
    if (s.big && a > 0.12) {
      ctx.globalAlpha = Math.min(1, a * 0.55);
      ctx.strokeStyle = 'rgba(255,244,214,.9)';
      ctx.lineWidth = 0.7;
      const L = s.size * 1.5;
      ctx.beginPath();
      ctx.moveTo(s.x - L, s.y);
      ctx.lineTo(s.x + L, s.y);
      ctx.moveTo(s.x, s.y - L);
      ctx.lineTo(s.x, s.y + L);
      ctx.stroke();
    }
  }
  ctx.restore();
}

export interface TreeP {
  x: number; y: number; t: number; depth?: number; col: ColName; size: number; alpha: number;
  ph: number; sp: number; tw: number; kind: number;
}

/** Particle tree: 270 body + 96 gold garland + 30 accents = 396 points (identical to the prototype seed). */
export function makeTree(seed: number): TreeP[] {
  const r = mulberry32(seed);
  const pts: TreeP[] = [];
  const bodyCols: ColName[] = ['teal', 'teal', 'teal', 'mint', 'mint', 'white', 'gold', 'amber', 'teal', 'mint'];
  for (let i = 0; i < 270; i++) {
    const t = Math.pow(r(), 0.68);
    const theta = r() * TAU;
    const lr = Math.pow(r(), 0.42);
    let rad = t * 96 * (0.32 + 0.68 * lr);
    const tier = 0.5 + 0.5 * Math.sin(t * Math.PI * 8 + 0.4);
    rad *= 0.92 + 0.08 * tier;
    const depth = Math.sin(theta);
    const front = 0.5 + 0.5 * depth;
    const col = bodyCols[Math.floor(r() * bodyCols.length)]!;
    pts.push({
      x: 150 + rad * Math.cos(theta), y: 130 + t * 346 + rad * 0.17 * depth, t, depth, col,
      size: (col === 'gold' || col === 'amber' ? 8.5 : 6.4) + r() * 4.2 + front * 3.4,
      alpha: (0.34 + 0.66 * front) * (0.72 + 0.28 * r()), ph: r() * TAU, sp: 0.8 + r() * 1.6, tw: 0.62 + r() * 0.38, kind: 0,
    });
  }
  const bands: [number, number, number][] = [[0.12, 0.28, 0.5], [0.32, 0.48, 2.2], [0.52, 0.68, 3.9], [0.72, 0.88, 5.6]];
  for (let b = 0; b < bands.length; b++) {
    const band = bands[b]!;
    for (let i = 0; i < 24; i++) {
      const u = i / 23;
      const tt = band[0] + (band[1] - band[0]) * u;
      const th = band[2] + u * TAU * 1.12;
      const rd = tt * 96 * 1.03;
      const dp = Math.sin(th);
      const fr = 0.5 + 0.5 * dp;
      pts.push({
        x: 150 + rd * Math.cos(th), y: 130 + tt * 346 + rd * 0.17 * dp, t: tt, depth: dp,
        col: i % 6 === 0 ? 'white' : 'gold', size: 9.4 + fr * 4.6, alpha: 0.72 + 0.28 * fr,
        ph: r() * TAU, sp: 1 + r(), tw: 0.6 + 0.4 * r(), kind: 1,
      });
    }
  }
  const accCols: ColName[] = ['gold', 'gold', 'white', 'mint', 'amber'];
  for (let i = 0; i < 30; i++) {
    const ta = Math.pow(r(), 0.7);
    const tha = r() * TAU;
    const rda = ta * 96 * (0.7 + 0.3 * r());
    const dpa = Math.sin(tha);
    const fra = 0.5 + 0.5 * dpa;
    pts.push({
      x: 150 + rda * Math.cos(tha), y: 130 + ta * 346 + rda * 0.17 * dpa, t: ta, depth: dpa,
      col: accCols[Math.floor(r() * accCols.length)]!, size: 9.5 + r() * 4.5 + fra * 2, alpha: 0.85,
      ph: r() * TAU, sp: 1.1 + r() * 1.2, tw: 0.5 + 0.5 * r(), kind: 2,
    });
  }
  return pts;
}

/** Tiny particle tree for the wordmark (star at local 0,0). */
export function makeMini(): TreeP[] {
  const r = mulberry32(7070);
  const pts: TreeP[] = [];
  for (let i = 0; i < 30; i++) {
    const t = Math.pow(r(), 0.7);
    const theta = r() * TAU;
    const rad = t * 15 * (0.35 + 0.65 * r());
    const depth = Math.sin(theta);
    const front = 0.5 + 0.5 * depth;
    pts.push({
      x: rad * Math.cos(theta), y: 8 + t * 34 + rad * 0.2 * depth, t, col: r() < 0.62 ? 'teal' : 'mint',
      size: 4.6 + r() * 2.4 + front * 1.2, alpha: 0.5 + 0.5 * front, ph: r() * TAU, sp: 1 + r(), tw: 0.6 + 0.4 * r(), kind: 0,
    });
  }
  for (let i = 0; i < 9; i++) {
    const u = i / 8;
    const tt = 0.2 + 0.72 * u;
    const th = 0.6 + u * TAU * 1.25;
    const rd = tt * 15 * 1.05;
    const dp = Math.sin(th);
    const fr = 0.5 + 0.5 * dp;
    pts.push({
      x: rd * Math.cos(th), y: 8 + tt * 34 + rd * 0.2 * dp, t: tt, col: 'gold',
      size: 6.2 + fr * 2, alpha: 0.85 + 0.15 * fr, ph: r() * TAU, sp: 1.2, tw: 0.5, kind: 1,
    });
  }
  return pts;
}

export const TREE = makeTree(4242);
export const MINI = makeMini();

export interface DrawTreeOpts {
  alpha?: number; s?: number; px?: number; py?: number; ax?: number; ay?: number;
  dx?: number; dy?: number; time?: number; twinkle?: number;
  reveal?: ((p: TreeP, i: number) => number) | null; boost?: number;
}

export function drawTree(ctx: CanvasRenderingContext2D, pts: TreeP[], o: DrawTreeOpts = {}): void {
  const alpha = o.alpha === undefined ? 1 : o.alpha;
  if (alpha <= 0.003) return;
  const s = o.s === undefined ? 1 : o.s;
  const px = o.px === undefined ? 150 : o.px;
  const py = o.py === undefined ? 106 : o.py;
  const ax = o.ax === undefined ? px : o.ax;
  const ay = o.ay === undefined ? py : o.ay;
  const dx = o.dx || 0;
  const dy = o.dy || 0;
  const time = o.time || 0;
  const twinkle = o.twinkle === undefined ? 1 : o.twinkle;
  const reveal = o.reveal || null;
  const boost = o.boost || 1;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    let k = 1;
    if (reveal) {
      k = reveal(p, i);
      if (!(k > 0.004)) continue;
    }
    const x = ax + (p.x - px) * s + dx;
    const y = ay + (p.y - py) * s + dy;
    if (x < -26 || x > W + 26 || y < -26 || y > H + 26) continue;
    let tw = 1;
    if (twinkle > 0) tw = 1 - twinkle * (1 - (0.72 + 0.28 * Math.sin(time * p.sp + p.ph)));
    const a = alpha * p.alpha * Math.min(1, k) * tw;
    if (a <= 0.004) continue;
    const sz = p.size * s * (0.5 + 0.5 * Math.min(1.1, k)) * boost;
    drawDot(ctx, p.col, x, y, sz, a);
  }
  ctx.restore();
}

export function starPath(ctx: CanvasRenderingContext2D, r: number, ri: number): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? ri : r;
    const x = Math.cos(a) * rr;
    const y = Math.sin(a) * rr;
    if (i) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  }
  ctx.closePath();
}

export function drawStar(
  ctx: CanvasRenderingContext2D, x: number, y: number, r: number, alpha: number,
  glow = 1, rot = 0,
): void {
  if (alpha <= 0.003 || r <= 0) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.globalCompositeOperation = 'lighter';
  drawDot(ctx, 'gold', 0, 0, r * 9.5 * (0.92 + 0.08 * glow), 0.5 * alpha * glow);
  drawDot(ctx, 'white', 0, 0, r * 4.2, 0.3 * alpha * glow);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = Math.min(1, alpha);
  const g = ctx.createLinearGradient(0, -r, 0, r);
  g.addColorStop(0, '#fff7dc');
  g.addColorStop(0.42, '#ffd27a');
  g.addColorStop(1, '#fdbb41');
  starPath(ctx, r, r * 0.47);
  ctx.fillStyle = g;
  ctx.strokeStyle = g;
  ctx.lineJoin = 'round';
  ctx.lineWidth = r * 0.27;
  ctx.shadowColor = `rgba(253,187,65,${0.7 * Math.min(1.2, glow)})`;
  ctx.shadowBlur = 16 * glow;
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.globalAlpha = Math.min(1, alpha) * 0.5;
  ctx.fillStyle = 'rgba(255,255,255,.6)';
  ctx.beginPath();
  ctx.ellipse(-r * 0.13, -r * 0.2, r * 0.22, r * 0.13, -0.55, 0, TAU);
  ctx.fill();
  ctx.restore();
}

export function drawRays(
  ctx: CanvasRenderingContext2D, x: number, y: number, alpha: number, progress: number,
  len: number, n: number, rot = 0,
): void {
  if (alpha <= 0.004) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const a = (i * TAU) / n;
    const long = i % 2 === 0;
    const L = (long ? len : len * 0.52) * (0.35 + 0.65 * easeOut(progress));
    const g = ctx.createLinearGradient(Math.cos(a) * 10, Math.sin(a) * 10, Math.cos(a) * L, Math.sin(a) * L);
    g.addColorStop(0, `rgba(255,246,220,${0.9 * alpha})`);
    g.addColorStop(0.45, `rgba(253,187,65,${0.42 * alpha})`);
    g.addColorStop(1, 'rgba(253,187,65,0)');
    ctx.strokeStyle = g;
    ctx.lineWidth = long ? 2.2 : 1.3;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 10, Math.sin(a) * 10);
    ctx.lineTo(Math.cos(a) * L, Math.sin(a) * L);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawFlash(ctx: CanvasRenderingContext2D, x: number, y: number, alpha: number, r: number): void {
  if (alpha <= 0.004) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  drawDot(ctx, 'white', x, y, r * 2.0, Math.min(1, alpha));
  drawDot(ctx, 'gold', x, y, r * 3.6, Math.min(1, alpha * 0.55));
  drawDot(ctx, 'mint', x, y, r * 5.2, Math.min(1, alpha * 0.22));
  ctx.restore();
}

export function drawBaseGlow(ctx: CanvasRenderingContext2D, alpha: number, time: number): void {
  if (alpha <= 0.004) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const pulse = 0.9 + 0.1 * Math.sin((time || 0) * 1.3);
  ctx.translate(150, 494);
  ctx.scale(1, 0.24);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 150);
  g.addColorStop(0, `rgba(127,224,208,${0.3 * alpha * pulse})`);
  g.addColorStop(0.42, `rgba(253,187,65,${0.11 * alpha * pulse})`);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, 150, 0, TAU);
  ctx.fill();
  ctx.restore();
}

interface Spark { a0: number; rad: number; ph: number; sp: number; size: number; spd: number; col: ColName }

const STAR_SPARKS: Spark[] = (() => {
  const r = mulberry32(909);
  const a: Spark[] = [];
  for (let i = 0; i < 10; i++) {
    a.push({
      a0: r() * TAU, rad: 27 + r() * 17, ph: r() * TAU, sp: 0.8 + r() * 1.4, size: 6 + r() * 4,
      spd: (r() < 0.5 ? 1 : -1) * (0.18 + r() * 0.25), col: i % 3 === 0 ? 'white' : 'gold',
    });
  }
  return a;
})();

export function drawStarSparks(
  ctx: CanvasRenderingContext2D, x: number, y: number, s: number, time: number,
  alpha: number, tw?: number, count = STAR_SPARKS.length,
): void {
  if (alpha <= 0.004) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < count; i++) {
    const q = STAR_SPARKS[i]!;
    const ang = q.a0 + time * q.spd;
    const rr = (q.rad + 3 * Math.sin(time * q.sp + q.ph)) * s;
    let k = 1;
    if (tw !== undefined) k = 1 - tw * (1 - (0.45 + 0.55 * (0.5 + 0.5 * Math.sin(time * q.sp * 1.7 + q.ph))));
    drawDot(ctx, q.col, x + Math.cos(ang) * rr, y + Math.sin(ang) * rr * 0.82, q.size * s, k * alpha);
  }
  ctx.restore();
}

const SEED_DOTS: [number, number, number, ColName][] = [
  [-1, -22, 8, 'teal'], [1, -22, 8, 'teal'], [-8, -12, 8, 'teal'], [0, -13, 9, 'mint'], [8, -12, 8, 'teal'],
  [-12, -2, 8, 'teal'], [-4, -2, 8, 'mint'], [4, -2, 8, 'teal'], [12, -2, 8, 'teal'],
  [-16, 8, 8, 'teal'], [-8, 8, 8, 'mint'], [0, 8, 8, 'teal'], [8, 8, 8, 'mint'], [16, 8, 8, 'teal'],
  [-10, 18, 8, 'teal'], [0, 18, 8, 'mint'], [10, 18, 8, 'teal'],
];

export function drawSeedMark(ctx: CanvasRenderingContext2D, cx: number, cy: number, alpha: number, s = 1, time = 0): void {
  if (alpha <= 0.004) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  drawDot(ctx, 'teal', cx, cy + 4 * s, 124 * s, 0.3 * alpha);
  drawDot(ctx, 'mint', cx, cy + 4 * s, 64 * s, 0.2 * alpha);
  for (let i = 0; i < SEED_DOTS.length; i++) {
    const d = SEED_DOTS[i]!;
    const tw = 0.8 + 0.2 * Math.sin((time || 0) * 2.4 + i);
    drawDot(ctx, d[3], cx + d[0] * s, cy + d[1] * s, d[2] * s, alpha * tw);
  }
  ctx.restore();
  drawStar(ctx, cx, cy - 28 * s, 5.6 * s, alpha, 1, 0);
}

export interface PlayOpts {
  mode: 'full' | 'short';
  reducedMotion: boolean;
}

export interface PlayHandle {
  done: Promise<void>;
  dispose(): void;
}

export interface Stage {
  stage: HTMLDivElement;
  fx: HTMLDivElement;
  over: HTMLDivElement;
  cv: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  api: { setBg(h: number, a?: number): void };
  addCanvas(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D };
  destroy(): void;
}

export function createStage(host: HTMLElement, reducedMotion: boolean): Stage {
  const stage = document.createElement('div');
  stage.className = `sp-stage${reducedMotion ? ' sp-rm' : ''}`;
  stage.setAttribute('aria-hidden', 'true');
  stage.innerHTML = '<div class="sp-bg-base"></div><div class="sp-bg-home"></div><div class="sp-bg-aurora"></div><div class="sp-fx"></div><canvas class="sp-cv"></canvas><div class="sp-over"></div>';
  host.appendChild(stage);
  const fx = stage.querySelector<HTMLDivElement>('.sp-fx')!;
  const over = stage.querySelector<HTMLDivElement>('.sp-over')!;
  const bg = stage.querySelector<HTMLDivElement>('.sp-bg-home')!;
  const au = stage.querySelector<HTMLDivElement>('.sp-bg-aurora')!;
  const cv = stage.querySelector<HTMLCanvasElement>('.sp-cv')!;

  const fit = (): number => {
    const vw = host.clientWidth || window.innerWidth || W;
    const vh = host.clientHeight || window.innerHeight || H;
    const s = Math.max(vw / W, vh / H);
    stage.style.transform = `translate(-50%,-50%) scale(${s.toFixed(4)})`;
    return s;
  };
  const s = fit();
  const dpr = Math.min(2.5, Math.max(2, window.devicePixelRatio || 2));
  const R = s * dpr;
  const sizeCanvas = (canvas: HTMLCanvasElement): CanvasRenderingContext2D => {
    canvas.width = Math.round(W * R);
    canvas.height = Math.round(H * R);
    const c = canvas.getContext('2d');
    if (!c) throw new Error('2d canvas unavailable');
    c.setTransform(R, 0, 0, R, 0, 0);
    return c;
  };
  const ctx = sizeCanvas(cv);
  const onResize = (): void => { fit(); };
  window.addEventListener('resize', onResize);

  return {
    stage, fx, over, cv, ctx,
    api: {
      setBg(h: number, a?: number) {
        bg.style.opacity = clamp(h).toFixed(3);
        au.style.opacity = clamp(a === undefined ? h * 0.85 : a).toFixed(3);
      },
    },
    addCanvas() {
      const canvas = document.createElement('canvas');
      canvas.className = 'sp-icv';
      const c = sizeCanvas(canvas);
      fx.appendChild(canvas);
      return { canvas, ctx: c };
    },
    destroy() {
      window.removeEventListener('resize', onResize);
      stage.remove();
    },
  };
}

export interface Built {
  render(ts: number): void;
  cleanup?: () => void;
}

/**
 * Shared rAF driver: full mode keeps the prototype's own 2.8-3.2 s keyframes, short compresses them into ~1 s,
 * then keeps the prototype's idle animation alive at 1x until dispose. `done` resolves when the entrance ends.
 */
export function playAnimation(
  host: HTMLElement, opts: PlayOpts, protoDurMs: number,
  factory: (stage: Stage) => Built,
): PlayHandle {
  const stage = createStage(host, opts.reducedMotion);
  let render: (ts: number) => void;
  let cleanup: (() => void) | undefined;
  try {
    const built = factory(stage);
    render = built.render;
    cleanup = built.cleanup;
  } catch (e) {
    stage.destroy();
    throw e;
  }
  let disposed = false;
  let raf = 0;
  let resolveDone!: () => void;
  const done = new Promise<void>((res) => { resolveDone = res; });
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(raf);
    try { cleanup?.(); } finally { stage.destroy(); }
  };
  if (opts.reducedMotion) {
    render(protoDurMs / 1000);
    resolveDone();
    return { done, dispose };
  }
  const modeMs = opts.mode === 'short' ? 1000 : protoDurMs;
  const speed = protoDurMs / modeMs;
  const start = performance.now();
  let resolved = false;
  const tick = (now: number): void => {
    if (disposed) return;
    const elapsed = now - start;
    const ts = elapsed < modeMs ? (elapsed * speed) / 1000 : protoDurMs / 1000 + (elapsed - modeMs) / 1000;
    render(ts);
    if (!resolved && elapsed >= modeMs) {
      resolved = true;
      resolveDone();
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return { done, dispose };
}

/** Per-frame inverse helper bound to the current ts. */
export const invAt = (ts: number) => (a: number, b: number): number => clamp((ts - a) / (b - a));
