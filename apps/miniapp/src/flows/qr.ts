import qrcode from 'qrcode-generator';

/** QR matrix (true = dark module) of `text`, error correction M. Loaded lazily: only the share sheet and the picture need it. */
export function qrMatrix(text: string): boolean[][] {
  const q = qrcode(0, 'M'); // type 0 = the smallest version that fits
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => q.isDark(r, c)));
}

/** One SVG path for all dark modules (1 unit per module). */
export const qrPath = (m: boolean[][]): string => m.flatMap((row, y) => row.flatMap((d, x) => (d ? [`M${x} ${y}h1v1h-1z`] : []))).join('');
