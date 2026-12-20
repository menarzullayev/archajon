import type { Region } from '../regions.ts';

/** The night globe (owner decision 38): one glowing dot per region. The database knows only the region, so a dot sits on the region's administrative
 *  centre city (city level, never a person's place). Coordinates are approximate, [latitude, longitude] in degrees. */
export interface LatLon { lat: number; lon: number }
export const PLACE_CITY: Record<Region, LatLon> = {
  toshkent_sh: { lat: 41.31, lon: 69.28 },      // Tashkent city
  toshkent_v: { lat: 41.07, lon: 69.33 },       // Tashkent region (Nurafshon)
  samarqand: { lat: 39.65, lon: 66.96 },
  buxoro: { lat: 39.77, lon: 64.42 },
  xorazm: { lat: 41.55, lon: 60.63 },           // Urgench
  navoiy: { lat: 40.10, lon: 65.38 },
  qashqadaryo: { lat: 38.86, lon: 65.80 },      // Qarshi
  surxondaryo: { lat: 37.22, lon: 67.28 },      // Termez
  jizzax: { lat: 40.12, lon: 67.84 },
  sirdaryo: { lat: 40.49, lon: 68.78 },         // Guliston
  fargona: { lat: 40.38, lon: 71.79 },
  andijon: { lat: 40.78, lon: 72.34 },
  namangan: { lat: 41.00, lon: 71.67 },
  qoraqalpogiston: { lat: 42.46, lon: 59.61 },  // Nukus
};

/** Brightness of a dot on a 0..1 scale: log of the trees, so one big city does not hide the small places. 0 trees -> 0, the largest -> 1. */
export function dotLevel(trees: number, maxTrees: number): number {
  if (trees <= 0 || maxTrees <= 0) return 0;
  return Math.min(1, Math.log1p(trees) / Math.log1p(maxTrees));
}

/** Globe orientation that turns `at` towards the viewer, as in `latLonToVector`: first the longitude (rotation about y), then the latitude (about x). */
export function frontAngles(at: LatLon): { x: number; y: number } {
  return { x: (at.lat * Math.PI) / 180, y: (-(at.lon + 90) * Math.PI) / 180 };
}

/** A point on the unit sphere: +x through lon 0 on the equator, +y to the north pole, -z through lon 90 (east). */
export function latLonToVector(lat: number, lon: number): [number, number, number] {
  const la = (lat * Math.PI) / 180;
  const lo = (lon * Math.PI) / 180;
  return [Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo)];
}

/** The Uzbekistan centre the globe opens on. */
export const UZ_CENTRE: LatLon = { lat: 41.4, lon: 64.6 };

export type Vec3 = readonly [number, number, number];
/** How squarely a point `p` of the unit sphere faces a camera at `cam`: the cosine of the angle between the surface normal and the line to the camera.
 *  Above 0 the point is on the visible side; the globe's horizon is 0. Used to hide the labels of far-side cities. */
export function facing(p: Vec3, cam: Vec3): number {
  const dx = cam[0] - p[0];
  const dy = cam[1] - p[1];
  const dz = cam[2] - p[2];
  const len = Math.hypot(dx, dy, dz);
  return len === 0 ? 0 : (p[0] * dx + p[1] * dy + p[2] * dz) / len;
}

/** The `n` regions with the most trees (never one without a tree), the ones that get a name label on the globe. Ties go by region code. */
export function topByTrees<T extends { region: Region; trees: number }>(places: readonly T[], n: number): T[] {
  return [...places].filter((p) => p.trees > 0).sort((a, b) => b.trees - a.trees || a.region.localeCompare(b.region)).slice(0, n);
}

/** Where a city's name sits next to its dot, chosen so the names of neighbours (Tashkent city and region, Fergana valley) do not run into each other. */
export type Side = 'n' | 's' | 'e' | 'w';
export const LABEL_SIDE: Record<Region, Side> = {
  toshkent_sh: 'n', toshkent_v: 'e', samarqand: 's', buxoro: 'w', xorazm: 'w', navoiy: 'w', qashqadaryo: 'w',
  surxondaryo: 's', jizzax: 'n', sirdaryo: 'n', fargona: 's', andijon: 'e', namangan: 'n', qoraqalpogiston: 'w',
};
