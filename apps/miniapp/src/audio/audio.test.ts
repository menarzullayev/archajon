import { describe, expect, it, vi } from 'vitest';
import { AudioService, MUTE_KEY } from './audio.ts';

const memory = (init: Record<string, string> = {}) => { const m = { ...init }; return { get: (k: string) => m[k] ?? null, set: (k: string, v: string) => { m[k] = v; }, dump: () => m }; };
const player = () => ({ play: vi.fn(async () => {}), pause: vi.fn() });

describe('AudioService', () => {
  it('is on by default but silent until the first user gesture unlocks it', () => {
    const p = player(); const a = new AudioService({ player: p, storage: memory() });
    expect(a.isMuted()).toBe(false);
    expect(p.play).not.toHaveBeenCalled();
    a.unlock();
    expect(p.play).toHaveBeenCalledTimes(1);
    a.unlock();
    expect(p.play).toHaveBeenCalledTimes(1);
  });
  it('mute pauses, unmute resumes, and the choice is persisted', () => {
    const p = player(); const s = memory(); const a = new AudioService({ player: p, storage: s });
    a.unlock(); a.setMuted(true);
    expect(p.pause).toHaveBeenCalled();
    expect(s.dump()[MUTE_KEY]).toBe('1');
    a.toggle();
    expect(a.isMuted()).toBe(false);
    expect(p.play).toHaveBeenCalledTimes(2);
    expect(s.dump()[MUTE_KEY]).toBe('0');
  });
  it('restores a stored mute: a new session stays silent after the first tap', () => {
    const p = player(); const a = new AudioService({ player: p, storage: memory({ [MUTE_KEY]: '1' }) });
    expect(a.isMuted()).toBe(true);
    a.unlock();
    expect(p.play).not.toHaveBeenCalled();
  });
  it('notifies subscribers and swallows a rejected play() (blocked or missing file)', async () => {
    const p = { play: vi.fn(() => Promise.reject(new Error('NotAllowedError'))), pause: vi.fn() };
    const a = new AudioService({ player: p, storage: memory() }); const seen = vi.fn(); const off = a.subscribe(seen);
    expect(() => a.unlock()).not.toThrow();
    a.toggle(); off(); a.toggle();
    expect(seen).toHaveBeenCalledTimes(2);
    await Promise.resolve();
  });
});
