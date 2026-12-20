import { describe, expect, it } from 'vitest';
import { REGIONS } from '../regions.ts';
import { LABEL_SIDE, PLACE_CITY, UZ_CENTRE, dotLevel, facing, frontAngles, latLonToVector, topByTrees } from './places.ts';

/** Rotation as the globe applies it: first about y (longitude), then about x (latitude), the order of `rotation.set(x, y, 0, 'XYZ')`. */
function turn(v: [number, number, number], a: { x: number; y: number }): [number, number, number] {
  const [x0, y0, z0] = v;
  const cy = Math.cos(a.y); const sy = Math.sin(a.y);
  const x1 = cy * x0 + sy * z0; const z1 = -sy * x0 + cy * z0;
  const cx = Math.cos(a.x); const sx = Math.sin(a.x);
  return [x1, cx * y0 - sx * z1, sx * y0 + cx * z1];
}

describe('the city table (owner decision 38: city level, one dot per region)', () => {
  it('has exactly the 14 region codes, each with a valid latitude and longitude inside Uzbekistan', () => {
    expect(Object.keys(PLACE_CITY).sort()).toEqual([...REGIONS].sort());
    expect(REGIONS).toHaveLength(14);
    for (const r of REGIONS) {
      const { lat, lon } = PLACE_CITY[r];
      expect(lat, r).toBeGreaterThanOrEqual(-90);
      expect(lat, r).toBeLessThanOrEqual(90);
      expect(lon, r).toBeGreaterThanOrEqual(-180);
      expect(lon, r).toBeLessThanOrEqual(180);
      // Uzbekistan spans about 37-46 N and 55-74 E
      expect(lat, r).toBeGreaterThan(37);
      expect(lat, r).toBeLessThan(46);
      expect(lon, r).toBeGreaterThan(55);
      expect(lon, r).toBeLessThan(74);
    }
  });

  it('the vector of every place is a unit vector', () => {
    for (const r of REGIONS) {
      const [x, y, z] = latLonToVector(PLACE_CITY[r].lat, PLACE_CITY[r].lon);
      expect(Math.hypot(x, y, z), r).toBeCloseTo(1, 10);
    }
  });

  it('the globe opens with Uzbekistan facing the viewer (+z)', () => {
    const [x, y, z] = turn(latLonToVector(UZ_CENTRE.lat, UZ_CENTRE.lon), frontAngles(UZ_CENTRE));
    expect(x).toBeCloseTo(0, 10);
    expect(y).toBeCloseTo(0, 10);
    expect(z).toBeCloseTo(1, 10);
  });
});

describe('which city names show (label culling)', () => {
  it('facing is 1 at the middle of the visible side, 0 at the horizon and negative on the far side', () => {
    const cam: [number, number, number] = [0, 0, 3];
    expect(facing([0, 0, 1], cam)).toBeCloseTo(1, 10);
    expect(facing([0, 0, -1], cam)).toBeCloseTo(-1, 10);
    // the horizon of a camera at distance 3 is where the surface normal is perpendicular to the line of sight: z = 1/3
    expect(facing([Math.sqrt(1 - 1 / 9), 0, 1 / 3], cam)).toBeCloseTo(0, 10);
    expect(facing([1, 0, 0], cam)).toBeLessThan(0);
  });

  it('a city on the far side is culled, one on the near side is not (after the globe turns by 180 degrees)', () => {
    const cam: [number, number, number] = [0, 0, 1.6];
    const front = turn(latLonToVector(UZ_CENTRE.lat, UZ_CENTRE.lon), frontAngles(UZ_CENTRE));
    expect(facing(front, cam)).toBeGreaterThan(0.9);
    expect(facing([-front[0], -front[1], -front[2]], cam)).toBeLessThan(0);
  });

  it('every region has a label side, and Tashkent city and region do not share one', () => {
    expect(Object.keys(LABEL_SIDE).sort()).toEqual([...REGIONS].sort());
    expect(LABEL_SIDE.toshkent_sh).not.toBe(LABEL_SIDE.toshkent_v);
  });

  it('topByTrees picks the most trees first, drops regions without a tree and breaks ties by code', () => {
    const p = (region: (typeof REGIONS)[number], trees: number) => ({ region, trees, score: 0 });
    const list = [p('buxoro', 3), p('samarqand', 42), p('toshkent_sh', 120), p('xorazm', 0), p('andijon', 3), p('navoiy', 7)];
    expect(topByTrees(list, 4).map((x) => x.region)).toEqual(['toshkent_sh', 'samarqand', 'navoiy', 'andijon']);
    expect(topByTrees(list, 10).map((x) => x.region)).not.toContain('xorazm');
    expect(topByTrees([], 5)).toEqual([]);
    expect(list[0]!.region).toBe('buxoro');   // the input is not reordered
  });
});

describe('brightness of a dot (log scale of the trees)', () => {
  it('no tree -> no light; the biggest region -> full light; the scale is monotonic', () => {
    expect(dotLevel(0, 120)).toBe(0);
    expect(dotLevel(120, 120)).toBeCloseTo(1, 10);
    expect(dotLevel(1, 120)).toBeLessThan(dotLevel(2, 120));
    expect(dotLevel(10, 120)).toBeLessThan(dotLevel(60, 120));
  });

  it('is logarithmic: a region with a tenth of the trees is far brighter than a tenth of the level', () => {
    const level = dotLevel(12, 120);
    expect(level).toBeGreaterThan(0.1 * 2);
    expect(level).toBeLessThan(1);
  });

  it('never exceeds 1 and is 0 when there is nothing to scale against', () => {
    expect(dotLevel(500, 120)).toBe(1);
    expect(dotLevel(5, 0)).toBe(0);
  });
});
