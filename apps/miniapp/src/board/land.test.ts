import { describe, expect, it } from 'vitest';
import { MASK_H, MASK_W, decodeMask, isLand, landPoints } from './land.ts';
import { LAND_MASK_B64 } from './landmask.ts';

const mask = decodeMask(LAND_MASK_B64);

describe('the land mask (360 x 180 bits)', () => {
  it('holds exactly 360 x 180 bits', () => {
    expect(mask.length).toBe((MASK_W * MASK_H) / 8);
  });

  it('knows land from water: Tashkent, Cairo and Moscow are land; the mid-Atlantic, the Pacific and the Arabian Sea are water', () => {
    expect(isLand(mask, 41.31, 69.28)).toBe(true);    // Tashkent
    expect(isLand(mask, 30.04, 31.24)).toBe(true);    // Cairo
    expect(isLand(mask, 55.75, 37.62)).toBe(true);    // Moscow
    expect(isLand(mask, 30, -40)).toBe(false);        // mid-Atlantic
    expect(isLand(mask, 0, -150)).toBe(false);        // Pacific
    expect(isLand(mask, 15, 65)).toBe(false);         // Arabian Sea
  });

  it('wraps longitudes and clamps latitudes instead of reading outside the mask', () => {
    expect(isLand(mask, 41.31, 69.28 + 360)).toBe(true);
    expect(isLand(mask, 41.31, 69.28 - 360)).toBe(true);
    expect(() => isLand(mask, 95, 0)).not.toThrow();
    expect(() => isLand(mask, -95, 180)).not.toThrow();
  });
});

describe('the dot matrix', () => {
  const pts = landPoints(mask);
  const n = pts.length / 2;

  it('has a sane number of dots for one draw call (thousands, not tens of thousands)', () => {
    expect(n).toBeGreaterThan(6000);
    expect(n).toBeLessThan(20000);
  });

  it('puts every dot on land, inside the valid lat/lon range', () => {
    for (let i = 0; i < n; i++) {
      const lat = pts[i * 2]!;
      const lon = pts[i * 2 + 1]!;
      expect(Math.abs(lat)).toBeLessThanOrEqual(90);
      expect(Math.abs(lon)).toBeLessThanOrEqual(180);
      if (!isLand(mask, lat, lon)) throw new Error(`dot ${i} at ${lat},${lon} is not on land`);
    }
  });

  it('thins out towards the poles: a band near 70N keeps fewer dots per land cell than one near the equator', () => {
    const keep = (lo: number, hi: number) => {
      let kept = 0;
      for (let i = 0; i < n; i++) if (pts[i * 2]! >= lo && pts[i * 2]! < hi) kept++;
      let cells = 0;
      for (let lat = lo + 0.5; lat < hi; lat++) for (let lon = -179.5; lon < 180; lon++) if (isLand(mask, lat, lon)) cells++;
      return kept / cells;
    };
    expect(keep(0, 10)).toBeGreaterThan(0.9);
    expect(keep(65, 75)).toBeLessThan(0.6);
  });

  it('keeps Central Asia dotted (Uzbekistan has dozens of dots)', () => {
    let inUz = 0;
    for (let i = 0; i < n; i++) if (pts[i * 2]! > 37 && pts[i * 2]! < 45 && pts[i * 2 + 1]! > 56 && pts[i * 2 + 1]! < 73) inUz++;
    expect(inUz).toBeGreaterThan(40);
  });
});
