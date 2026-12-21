// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { cameraAt, captionAt, lightAt, makeLights, markOpeningSeen, openingDue, ZOOM_START } from './opening.ts';
import { mulberry32 } from './runtime.ts';

beforeEach(() => { localStorage.clear(); window.history.replaceState({}, '', '/'); });

describe('the first opening (idea 5)', () => {
  it('is due once per device, never for a deep link, and not for people who already use the app', () => {
    expect(openingDue('tree_x', false)).toBe(false);
    expect(openingDue(null, true)).toBe(false); // e2e
    expect(openingDue(null, false)).toBe(true);
    markOpeningSeen();
    expect(openingDue(null, false)).toBe(false);
    localStorage.clear();
    localStorage.setItem('archajon.splash.last', '4');
    expect(openingDue(null, false)).toBe(false);
  });
  it('the camera draws back in one move, from one light to the whole tree', () => {
    expect(cameraAt(0).zoom).toBeCloseTo(ZOOM_START);
    let last = Infinity;
    for (let i = 0; i <= 100; i++) { const { zoom } = cameraAt(i / 100); expect(zoom).toBeLessThanOrEqual(last + 1e-9); last = zoom; }
    expect(cameraAt(1).zoom).toBeCloseTo(1);
  });
  it('the first light is "you"; the nearest lights come on first and all are on before the end', () => {
    const l = makeLights(300, mulberry32(1));
    expect(l).toHaveLength(300);
    expect(l[0]!.d).toBe(0);
    expect(lightAt(0.1)).toBeLessThan(lightAt(0.9));
    for (const x of l) { expect(x.d).toBeLessThanOrEqual(1); expect(lightAt(x.d) + 0.08).toBeLessThan(0.74); }
    expect([0, 0.4, 0.9].map(captionAt)).toEqual([0, 1, 2]);
  });
});
