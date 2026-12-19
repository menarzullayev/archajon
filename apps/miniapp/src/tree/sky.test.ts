// @vitest-environment node
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  AURORA_BANDS, PARTICLE_STAR_R,
  auroraBandDefs, buildStar, crescentShape, particleStarDots, pointInPolygon, resolveSky, starPolygon, starfieldDots,
} from './sky.ts';
import { H } from './sceneKit.ts';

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
  it('accepts the crescent star style', () => {
    expect(resolveSky({ sky: { star: 'crescent' } })).toEqual({ star: 'crescent', sky: 'aurora' });
    expect(resolveSky({ star: 'crescent', sky: 'moon' })).toEqual({ star: 'crescent', sky: 'moon' });
  });
});

describe('buildStar', () => {
  const starCtx = () => {
    const scene = new THREE.Scene();
    return {
      scene,
      camera: new THREE.PerspectiveCamera(),
      haloTex: new THREE.Texture(),
      Q: { low: false, reduced: false, pixelRatio: 1 },
      burst: new THREE.Points(),
      registerMat: () => {},
    };
  };

  it('crescent is anchored and positioned like classic, including the bob, scale and burst', () => {
    const classicCtx = starCtx();
    const crescentCtx = starCtx();
    const classic = buildStar('classic', classicCtx);
    const crescent = buildStar('crescent', crescentCtx);
    expect(crescent.anchor.x).toBeCloseTo(0);
    expect(crescent.anchor.y).toBeCloseTo(H + 0.62);
    expect(crescent.anchor.z).toBeCloseTo(0);
    expect(crescent.anchor.equals(classic.anchor)).toBe(true);

    const t = 0.4;
    classic.update(t, 0.016, 1, 0);
    crescent.update(t, 0.016, 1, 0);
    const classicObj = classicCtx.scene.children[0]!;
    const crescentObj = crescentCtx.scene.children[0]!;
    expect(crescentObj.position.x).toBeCloseTo(classicObj.position.x);
    expect(crescentObj.position.y).toBeCloseTo(classicObj.position.y);
    expect(crescentObj.position.z).toBeCloseTo(classicObj.position.z);
    expect(crescentObj.position.y).toBeCloseTo(H + 0.62 + Math.sin(t * 1.6) * 0.03);
    expect(crescentObj.scale.x).toBeCloseTo(classicObj.scale.x);
    expect(crescentObj.rotation.y).toBeCloseTo(classicObj.rotation.y);
    expect(crescentCtx.burst.position.equals(classicCtx.burst.position)).toBe(true);
    expect(crescentCtx.burst.position.y).toBeCloseTo(crescentObj.position.y);

    crescent.dispose();
    expect(crescentCtx.scene.children).toHaveLength(0);
  });
});

describe('crescentShape', () => {
  it('stays inside the outer circle, outside the inner bite circle, and closes', () => {
    const R = 0.4, r = 0.33, dx = 0.17, dy = 0.07, eps = 1e-6;
    const shape = crescentShape(R, r, dx, dy);
    const pts = shape.getPoints(48);
    expect(pts.length).toBeGreaterThan(8);
    for (const p of pts) {
      expect(Math.hypot(p.x, p.y)).toBeLessThanOrEqual(R + eps);
      expect(Math.hypot(p.x - dx, p.y - dy)).toBeGreaterThanOrEqual(r - eps);
    }
    const first = pts[0]!, last = pts[pts.length - 1]!;
    expect(Math.hypot(first.x - last.x, first.y - last.y)).toBeLessThan(1e-6);
    expect(shape.curves.length).toBeGreaterThanOrEqual(2);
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
