import { describe, expect, it, vi } from 'vitest';
import { AudioService, MUTE_KEY, TRACK_KEY, TRACKS } from './audio.ts';
import { SFX_KEY, Sfx } from './sfx.ts';

const memory = (init: Record<string, string> = {}) => { const m = { ...init }; return { get: (k: string) => m[k] ?? null, set: (k: string, v: string) => { m[k] = v; }, dump: () => m }; };
const fakeCtx = () => {
  const param = () => ({ setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() });
  const made: unknown[] = [];
  const ctx = { currentTime: 0, destination: {}, state: 'running', resume: vi.fn(async () => {}),
    createOscillator: () => { const o = { type: '', frequency: param(), connect: vi.fn(), start: vi.fn(), stop: vi.fn() }; made.push(o); return o; },
    createGain: () => ({ gain: param(), connect: vi.fn() }) };
  return { ctx: ctx as never, made };
};

describe('sound effects (separate from the music, owner decision 19)', () => {
  it('play on by default, are muted by their own switch, and the choice is kept', () => {
    const s = memory(); const { ctx, made } = fakeCtx(); const fx = new Sfx(s, () => ctx);
    expect(fx.chime()).toBe(3);
    fx.setMuted(true);
    expect(fx.tap()).toBe(0);
    expect(s.dump()[SFX_KEY]).toBe('1');
    expect(new Sfx(memory({ [SFX_KEY]: '1' }), () => ctx).isMuted()).toBe(true);
    expect(made).toHaveLength(3);
  });
  it('without Web Audio every effect is a silent no-op', () => {
    const fx = new Sfx(memory(), () => null);
    expect(fx.tap()).toBe(0); expect(fx.sparkle()).toBe(0);
  });
  it('muting the effects leaves the music alone (and the other way round)', () => {
    const s = memory(); const fx = new Sfx(s, () => null); const music = new AudioService({ player: { play: vi.fn(), pause: vi.fn() }, storage: s });
    fx.setMuted(true);
    expect(music.isMuted()).toBe(false);
    music.setMuted(true);
    expect(fx.isMuted()).toBe(true); expect(s.dump()[MUTE_KEY]).toBe('1');
  });
});

describe('music player tunes', () => {
  it('starts on the first tune, keeps a chosen one, and choosing a tune turns the music on', () => {
    const s = memory({ [MUTE_KEY]: '1' }); const p = { play: vi.fn(async () => {}), pause: vi.fn(), setSrc: vi.fn() };
    const a = new AudioService({ player: p, storage: s });
    expect(a.getTrack()).toBe(TRACKS[0]);
    expect(p.setSrc).toHaveBeenCalledWith(TRACKS[0]);
    a.unlock(); a.setTrack('bells');
    expect(p.setSrc).toHaveBeenLastCalledWith('bells');
    expect(a.isMuted()).toBe(false); expect(p.play).toHaveBeenCalled();
    expect(new AudioService({ player: p, storage: memory({ [TRACK_KEY]: 'music-box' }) }).getTrack()).toBe('music-box');
    expect(new AudioService({ player: p, storage: memory({ [TRACK_KEY]: 'nope' }) }).getTrack()).toBe(TRACKS[0]);
  });
});
