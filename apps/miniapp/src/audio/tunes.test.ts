import { describe, expect, it } from 'vitest';
import { TRACKS } from './audio.ts';
import { TUNE_SECONDS, TUNES } from './tunes.ts';

describe('the synthesised tunes (owner decision 103)', () => {
  it('a loop of 60-120 seconds for each of the four tunes', () => {
    expect(TUNE_SECONDS).toBeGreaterThanOrEqual(60);
    expect(TUNE_SECONDS).toBeLessThanOrEqual(120);
    expect(Object.keys(TUNES).sort()).toEqual([...TRACKS].sort());
  });

  for (const id of TRACKS) {
    it(`${id}: audible, inside the loop, and the same on every call (seamless, no click at the end)`, () => {
      const notes = TUNES[id]();
      expect(notes.length).toBeGreaterThan(20);
      for (const n of notes) {
        expect(n.at).toBeGreaterThanOrEqual(0);
        expect(n.at + n.len).toBeLessThanOrEqual(TUNE_SECONDS);
        expect(n.f).toBeGreaterThan(40);
        expect(n.f).toBeLessThan(5000);
        expect(n.gain ?? 0.08).toBeLessThanOrEqual(0.08);   // quiet by default
      }
      expect(TUNES[id]()).toEqual(notes);
    });
  }
});
