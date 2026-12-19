// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  AURORA_BANDS, PARTICLE_STAR_R,
  auroraBandDefs, particleStarDots, pointInPolygon, resolveSky, starPolygon, starfieldDots,
} from './sky.ts';

const seeded = (seed: number): (() => number) => {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
};

describe('resolveSky', () => {
  it('defaults to the owner decision 29 styles: particle star and aurora sky', () => {
    expect(resolveSky()).toEqual({ star: 'particles', sky: 'aurora' });
    expect(resolveSky({})).toEqual({ star: 'particles', sky: 'aurora' });
    expect(resolveSky({ sky: {} })).toEqual({ star: 'particles', sky: 'aurora' });
  });
  it('passes explicit styles through and fills only the missing half', () => {
    expect(resolveSky({ sky: { star: 'classic', sky: 'moon' } })).toEqual({ star: 'classic', sky: 'moon' });
    expect(resolveSky({ sky: { star: 'snowflake' } })).toEqual({ star: 'snowflake', sky: 'aurora' });
    expect(resolveSky({ sky: { sky: 'none' } })).toEqual({ star: 'particles', sky: 'none' });
    expect(resolveSky({ star: 'neon', sky: 'thin' })).toEqual({ star: 'neon', sky: 'thin' });
  });
});

describe('particle star points', () => {
  it('returns the expected counts inside the star radius for normal and low quality', () => {
    const normal = particleStarDots(PARTICLE_STAR_R, false, seeded(7));
    const low = particleStarDots(PARTICLE_STAR_R, true, seeded(7));
    expect(normal.length).toBeGreaterThanOrEqual(200 + 90);
    expect(normal.length).toBeLessThanOrEqual(200 + 90 + 24);
    expect(low.length).toBeGreaterThanOrEqual(130 + 60);
    expect(low.length).toBeLessThanOrEqual(130 + 60 + 24);
    expect(low.length).toBeLessThan(normal.length);
    for (const p of [...normal, ...low]) {
      expect(Math.hypot(p.pos[0], p.pos[1])).toBeLessThanOrEqual(PARTICLE_STAR_R + 1e-9);
      expect(Math.abs(p.pos[2])).toBeLessThanOrEqual(0.04 + 1e-9);
      expect(p.scale).toBeGreaterThan(0);
    }
  });
  it('has a 10-point polygon and a point-in-polygon test that agrees with the centre and outside', () => {
    const poly = starPolygon(PARTICLE_STAR_R);
    expect(poly).toHaveLength(10);
    expect(pointInPolygon(poly, 0, 0)).toBe(true);
    expect(pointInPolygon(poly, PARTICLE_STAR_R, PARTICLE_STAR_R)).toBe(false);
    expect(pointInPolygon(poly, 0, PARTICLE_STAR_R + 0.01)).toBe(false);
  });
});

describe('aurora bands and starfield', () => {
  it('uses fewer bands in low quality and centers them', () => {
    const full = auroraBandDefs(false);
    const low = auroraBandDefs(true);
    expect(full).toHaveLength(AURORA_BANDS.length);
    expect(low).toHaveLength(2);
    expect(low.length).toBeLessThan(full.length);
    expect(full[0]!.a).toBe(AURORA_BANDS[0]!.a);
    expect(full[0]!.x + full[1]!.x + full[2]!.x).toBeCloseTo(0, 6);
    expect(low[0]!.x + low[1]!.x).toBeCloseTo(0, 6);
  });
  it('generates the requested number of starfield dots in the sky box', () => {
    const dots = starfieldDots(40, seeded(3));
    expect(dots).toHaveLength(40);
    for (const d of dots) {
      expect(d.pos[0]).toBeGreaterThanOrEqual(-5.5); expect(d.pos[0]).toBeLessThanOrEqual(5.5);
      expect(d.pos[1]).toBeGreaterThanOrEqual(2.8); expect(d.pos[1]).toBeLessThanOrEqual(8.2);
      expect(d.pos[2]).toBeGreaterThanOrEqual(-5.5); expect(d.pos[2]).toBeLessThanOrEqual(-1.5);
    }
  });
});
