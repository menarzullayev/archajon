import { qrMatrix } from './qr.ts';

export const IMAGE_W = 1080, IMAGE_H = 1920;
const token = (name: string, fallback: string): string => (typeof document === 'undefined' ? fallback : getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback);

/** Splits `text` into at most `max` lines that fit `width` (the last line gets an ellipsis). */
export function wrapLines(measure: (s: string) => number, text: string, width: number, max: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const w of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${w}` : w;
    if (measure(next) <= width || !line) line = next; else { out.push(line); line = w; }
  }
  if (line) out.push(line);
  if (out.length > max) { out.length = max; out[max - 1] = `${out[max - 1]!.replace(/.$/, '')}…`; }
  return out;
}

/** Draws the tree card (1080x1920, the story format) on `ctx`. Pure drawing: no DOM except the theme colours. */
export function drawShareCard(ctx: CanvasRenderingContext2D, o: { title: string; ownerName: string; link: string; caption: string }): void {
  const bg = token('--c-bg', '#0b3d3a'), primary = token('--c-primary', '#14746f'), accent = token('--c-accent', '#f2b84b'), text = token('--c-text', '#ffffff'), coral = token('--c-coral', '#e8665a'), snow = token('--c-snow', '#ffffff');
  const font = token('--font-heading', 'system-ui, sans-serif');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, IMAGE_W, IMAGE_H);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  // title, wrapped
  ctx.fillStyle = text; ctx.font = `700 76px ${font}`;
  const lines = wrapLines((s) => ctx.measureText(s).width, o.title, 900, 2);
  lines.forEach((l, i) => ctx.fillText(l, IMAGE_W / 2, 150 + i * 92));
  ctx.font = `600 44px ${font}`; ctx.globalAlpha = 0.8;
  wrapLines((s) => ctx.measureText(s).width, o.caption, 900, 2).forEach((l, i) => ctx.fillText(l, IMAGE_W / 2, 150 + lines.length * 92 + 20 + i * 56));
  ctx.globalAlpha = 1;
  // tree: three layers, a trunk, a star and baubles
  const cx = IMAGE_W / 2, top = 470;
  ctx.fillStyle = coral; ctx.fillRect(cx - 40, top + 560, 80, 70);
  ctx.fillStyle = primary;
  [[0, 200, 250], [150, 280, 330], [310, 360, 410]].forEach(([dy, w]) => { ctx.beginPath(); ctx.moveTo(cx, top + dy! - 20); ctx.lineTo(cx + w! / 1.2, top + dy! + 250); ctx.lineTo(cx - w! / 1.2, top + dy! + 250); ctx.closePath(); ctx.fill(); });
  ctx.fillStyle = accent;
  ctx.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 24 : 56, a = (Math.PI / 5) * i - Math.PI / 2; ctx.lineTo(cx + r * Math.cos(a), top - 50 + r * Math.sin(a)); } ctx.closePath(); ctx.fill();
  [[-130, 170], [100, 190], [-40, 330], [170, 400], [-210, 450], [20, 500], [-100, 560]].forEach(([dx, dy], i) => { ctx.fillStyle = i % 2 ? accent : snow; ctx.beginPath(); ctx.arc(cx + dx!, top + dy!, 24, 0, Math.PI * 2); ctx.fill(); });
  // QR on a white card
  const m = qrMatrix(o.link), cell = Math.floor(520 / (m.length + 8)), size = cell * (m.length + 8), x0 = (IMAGE_W - size) / 2, y0 = 1130;
  ctx.fillStyle = '#fff'; ctx.fillRect(x0, y0, size, size);
  ctx.fillStyle = '#000';
  m.forEach((row, r) => row.forEach((d, c) => { if (d) ctx.fillRect(x0 + (c + 4) * cell, y0 + (r + 4) * cell, cell, cell); }));
  ctx.fillStyle = text; ctx.font = `600 38px ${font}`;
  ctx.fillText(o.link.replace(/^https?:\/\//, ''), cx, y0 + size + 70);
  ctx.fillStyle = accent; ctx.font = `700 54px ${font}`; ctx.fillText('Archajon', cx, 1810);
}

/** Renders the card to a PNG. Throws when the browser has no canvas. */
export async function renderShareImage(o: { title: string; ownerName: string; link: string; caption: string }): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = IMAGE_W; canvas.height = IMAGE_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('NO_CANVAS');
  drawShareCard(ctx, o);
  return await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('NO_BLOB'))), 'image/png'));
}
