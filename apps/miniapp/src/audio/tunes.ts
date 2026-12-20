import type { Note } from './notes.ts';

// The four background tunes (owner decision 103): synthesised here, no files, nothing to license. Each is one ~96 s phrase that
// loops seamlessly: every note ends before the loop end, and the same seed gives the same tune on every visit. Calm and quiet.
export const TUNE_SECONDS = 96;
const END = TUNE_SECONDS - 0.1;
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);

/** A small seeded generator (mulberry32): deterministic, so the phrase never changes between visits. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r: () => number, a: readonly number[]) => a[Math.floor(r() * a.length)] ?? a[0] ?? 0;
/** Drops anything that would run past the loop end, so the loop cannot click. */
const fit = (notes: Note[]) => notes.filter((n) => n.at + n.len <= END);

/** Soft winter ambience: a slow pad under a pentatonic melody of long sine notes. */
function winterNight(): Note[] {
  const r = rng(11);
  const chords = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
  const out: Note[] = [];
  for (let i = 0; i * 8 < TUNE_SECONDS; i++) for (const m of chords[i % 4] ?? []) out.push({ f: hz(m - 12), at: i * 8, len: 7.8, type: 'triangle', gain: 0.03 });
  const scale = [69, 72, 74, 76, 79];
  for (let at = 0.5; ; ) {
    const len = 1.6 + r() * 1.2;
    out.push({ f: hz(pick(r, scale)), at, len, gain: 0.05 });
    at += len + 0.4 + r() * 1.2;
    if (at + 1.6 > END) break;
  }
  return fit(out);
}

/** Bells: a sparse melody of bell strikes (a fundamental plus an inharmonic partial that decays faster). */
function bells(): Note[] {
  const r = rng(23);
  const scale = [62, 64, 66, 69, 71, 74, 76];
  const out: Note[] = [];
  for (let at = 0.2; at < END; at += 0.6 + r() * 1.1) {
    const m = pick(r, scale) + (r() < 0.35 ? 12 : 0);
    out.push({ f: hz(m), at, len: 2.4, gain: 0.07 }, { f: hz(m) * 2.76, at, len: 1.2, gain: 0.02 });
  }
  return fit(out);
}

/** Music box: short bright plucks that arpeggiate over a slow chord cycle, with a low drone under each chord. */
function musicBox(): Note[] {
  const r = rng(37);
  const chords = [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]];
  const out: Note[] = [];
  for (let at = 0; at < END; at += 0.25 + (r() < 0.5 ? 0.25 : 0)) {
    const tones = chords[Math.floor(at / 2) % 4] ?? [60];
    out.push({ f: hz(pick(r, tones) + 12), at, len: 0.6, gain: 0.045 });
  }
  for (let at = 0; at < END; at += 2) out.push({ f: hz((chords[Math.floor(at / 2) % 4] ?? [48])[0]! - 24), at, len: 1.9, type: 'triangle', gain: 0.02 });
  return fit(out);
}

/** Gentle festive: a waltz-like bass on the first and fifth beats and a light major melody on the others. */
function festive(): Note[] {
  const r = rng(51);
  const roots = [48, 53, 55, 48];
  const scale = [72, 74, 76, 79, 81];
  const beat = 0.5;
  const out: Note[] = [];
  for (let b = 0; b * beat < END; b++) {
    const bar = Math.floor(b / 8);
    const at = b * beat;
    if (b % 8 === 0 || b % 8 === 4) out.push({ f: hz(roots[bar % 4] ?? 48), at, len: 1.0, type: 'triangle', gain: 0.05 });
    if (r() < 0.7) out.push({ f: hz(pick(r, scale)), at, len: 0.4, type: 'triangle', gain: 0.045 });
  }
  return fit(out);
}

export const TUNES = {
  'winter-night': winterNight,
  bells,
  'music-box': musicBox,
  festive,
} as const;
