// The land of the night globe: decodes the 1-degree land mask (landmask.ts) and thins it into an even dot matrix.
// Kept apart from landmask.ts (generated, do not edit) and from places.ts (which the list needs without the mask).
export const MASK_W = 360;
export const MASK_H = 180;

/** The mask's bytes (360 x 180 bits, row-major, row 0 = 89.5N, col 0 = 179.5W, MSB first; 1 = land). */
export function decodeMask(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bit(mask: Uint8Array, row: number, col: number): boolean {
  const i = row * MASK_W + col;
  return (((mask[i >> 3] ?? 0) >> (7 - (i & 7))) & 1) === 1;
}

/** Is the 1-degree cell around (lat, lon) land? Longitudes wrap, latitudes clamp. */
export function isLand(mask: Uint8Array, lat: number, lon: number): boolean {
  const row = Math.min(MASK_H - 1, Math.max(0, Math.floor(90 - lat)));
  const col = (((Math.floor(lon + 180)) % MASK_W) + MASK_W) % MASK_W;
  return bit(mask, row, col);
}

/** Longest run of cells skipped near the poles (cos 0 would ask for infinity). */
const MAX_SKIP = 12;

/** One dot per land cell, thinned by 1/cos(lat) towards the poles so the density looks even on the sphere; every other row is staggered.
 *  Returns interleaved [lat, lon, lat, lon, ...] in degrees (cell centres). */
export function landPoints(mask: Uint8Array): Float32Array {
  const out: number[] = [];
  for (let row = 0; row < MASK_H; row++) {
    const lat = 89.5 - row;
    const skip = Math.min(MAX_SKIP, Math.max(1, Math.round(1 / Math.cos((lat * Math.PI) / 180))));
    for (let col = 0; col < MASK_W; col++) {
      if ((col + row * 3) % skip !== 0 || !bit(mask, row, col)) continue;
      out.push(lat, -179.5 + col);
    }
  }
  return Float32Array.from(out);
}
