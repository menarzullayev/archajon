import { describe, expect, it, vi } from 'vitest';
import { SFX_KEY, SFX_VOL_KEY, Sfx } from './sfx.ts';

const memory = (init: Record<string, string> = {}) => { const m = { ...init }; return { get: (k: string) => m[k] ?? null, set: (k: string, v: string) => { m[k] = v; }, dump: () => m }; };
const fakeCtx = () => {
  const param = () => ({ value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() });
  const made: unknown[] = [];
  const gains: { gain: ReturnType<typeof param>; connect: ReturnType<typeof vi.fn> }[] = [];
  const ctx = { currentTime: 0, destination: {}, state: 'running', resume: vi.fn(async () => {}),
    createOscillator: () => { const o = { type: '', frequency: param(), connect: vi.fn(), start: vi.fn(), stop: vi.fn() }; made.push(o); return o; },
    createGain: () => { const g = { gain: param(), connect: vi.fn() }; gains.push(g); return g; } };
  return { ctx: ctx as never, made, gains };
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
    expect(fx.answer()).toBe(0); expect(fx.claim()).toBe(0); expect(fx.purchase()).toBe(0);
  });
  it('the new effects each play their notes', () => {
    const { ctx } = fakeCtx(); const fx = new Sfx(memory(), () => ctx);
    expect(fx.answer()).toBe(2); expect(fx.next()).toBe(1); expect(fx.claim()).toBe(3); expect(fx.task()).toBe(1); expect(fx.purchase()).toBe(2);
  });
  it('the effects volume is kept, clamped to 0-100 %, and set on one shared gain', () => {
    const s = memory(); const { ctx, gains } = fakeCtx(); const fx = new Sfx(s, () => ctx);
    expect(fx.getVolume()).toBe(0.8);
    fx.tap();
    const master = gains[0]!;
    expect(master.gain.value).toBe(0.8);
    fx.setVolume(1.7);
    expect(fx.getVolume()).toBe(1); expect(master.gain.value).toBe(1);
    expect(s.dump()[SFX_VOL_KEY]).toBe('1');
    expect(new Sfx(memory({ [SFX_VOL_KEY]: '0.25' }), () => ctx).getVolume()).toBe(0.25);
  });
});
