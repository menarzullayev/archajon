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
