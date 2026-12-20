import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioService, MUSIC_VOL_KEY, MUTE_KEY, TRACK_KEY, TRACKS, filePlayer } from './audio.ts';

const memory = (init: Record<string, string> = {}) => { const m = { ...init }; return { get: (k: string) => m[k] ?? null, set: (k: string, v: string) => { m[k] = v; }, dump: () => m }; };
const named = (name: string) => Object.assign(new Error(name), { name });
/** A player whose play() answers with `result` (resolve, or reject with a named error). */
const player = (result: 'ok' | 'NotAllowedError' | 'TypeError' = 'ok') => ({
  play: vi.fn(() => (result === 'ok' ? Promise.resolve() : Promise.reject(named(result)))),
  pause: vi.fn(),
  setSrc: vi.fn(),
  setVolume: vi.fn(),
});
const flush = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => { vi.unstubAllGlobals(); });

describe('AudioService: the music state (owner decision 103)', () => {
  it('tries once on open and says playing only after the player really started', async () => {
    const p = player(); const a = new AudioService({ player: p, storage: memory() });
    expect(a.getStatus()).toBe('idle');
    await a.start();
    expect(p.play).toHaveBeenCalledTimes(1);
    expect(a.getStatus()).toBe('playing');
  });

  it('blocked by the browser: the chip state; the first tap starts it once; no more automatic retries', async () => {
    const p = player('NotAllowedError'); const a = new AudioService({ player: p, storage: memory() });
    await a.start();
    expect(a.getStatus()).toBe('blocked');
    p.play.mockImplementation(() => Promise.resolve());
    a.gesture();
    expect(p.play).toHaveBeenCalledTimes(2);
    await flush();
    expect(a.getStatus()).toBe('playing');
    a.gesture();
    expect(p.play).toHaveBeenCalledTimes(2);
  });

  it('the chip is an explicit tap: it always tries again', async () => {
    const p = player('NotAllowedError'); const a = new AudioService({ player: p, storage: memory() });
    await a.start();
    a.enable(); a.enable();
    expect(p.play).toHaveBeenCalledTimes(3);
  });

  it('a player failure other than a blocked one is the error state', async () => {
    const p = player('TypeError'); const a = new AudioService({ player: p, storage: memory() });
    await a.start();
    expect(a.getStatus()).toBe('error');
  });

  it('hidden pauses a playing tune; back in front resumes it only then', async () => {
    const p = player(); const a = new AudioService({ player: p, storage: memory() });
    await a.start();
    a.hidden();
    expect(p.pause).toHaveBeenCalled(); expect(a.getStatus()).toBe('paused');
    a.visible();
    expect(p.play).toHaveBeenCalledTimes(2);
    await flush();
    expect(a.getStatus()).toBe('playing');
  });

  it('hidden does nothing when the tune was not playing (blocked or muted)', async () => {
    const p = player('NotAllowedError'); const a = new AudioService({ player: p, storage: memory() });
    await a.start();
    a.hidden(); a.visible();
    expect(p.pause).not.toHaveBeenCalled(); expect(p.play).toHaveBeenCalledTimes(1);
  });

  it('a start that is still pending when the tune is muted does not leave it playing', async () => {
    const pending: (() => void)[] = [];
    const p = { play: vi.fn(() => new Promise<void>((r) => { pending.push(r); })), pause: vi.fn() };
    const a = new AudioService({ player: p, storage: memory() });
    const started = a.start();
    a.setMuted(true);
    pending.forEach((r) => r());
    await started;
    expect(a.getStatus()).toBe('off');
    expect(p.pause).toHaveBeenCalled();
  });

  it('mute pauses, unmute resumes, and the choice is persisted', async () => {
    const p = player(); const s = memory(); const a = new AudioService({ player: p, storage: s });
    await a.start(); a.setMuted(true);
    expect(p.pause).toHaveBeenCalled(); expect(a.getStatus()).toBe('off');
    expect(s.dump()[MUTE_KEY]).toBe('1');
    a.toggle();
    expect(a.isMuted()).toBe(false); expect(s.dump()[MUTE_KEY]).toBe('0');
    await flush();
    expect(a.getStatus()).toBe('playing');
  });

  it('a stored mute keeps the music silent from the start', async () => {
    const p = player(); const a = new AudioService({ player: p, storage: memory({ [MUTE_KEY]: '1' }) });
    expect(a.getStatus()).toBe('off');
    await a.start();
    expect(p.play).not.toHaveBeenCalled();
  });

  it('a chosen tune is kept, choosing one turns the music on, and an unknown stored tune falls back', async () => {
    const p = player(); const s = memory({ [MUTE_KEY]: '1' });
    const a = new AudioService({ player: p, storage: s });
    expect(p.setSrc).toHaveBeenCalledWith(TRACKS[0]);
    a.setTrack('bells');
    expect(p.setSrc).toHaveBeenLastCalledWith('bells');
    expect(a.isMuted()).toBe(false); expect(s.dump()[TRACK_KEY]).toBe('bells');
    expect(new AudioService({ player: p, storage: memory({ [TRACK_KEY]: 'music-box' }) }).getTrack()).toBe('music-box');
    expect(new AudioService({ player: p, storage: memory({ [TRACK_KEY]: 'nope' }) }).getTrack()).toBe(TRACKS[0]);
  });

  it('the music volume is quiet by default, clamped, persisted, and set on the player', () => {
    const p = player(); const s = memory(); const a = new AudioService({ player: p, storage: s });
    expect(a.getVolume()).toBe(0.35);
    a.setVolume(2);
    expect(a.getVolume()).toBe(1); expect(p.setVolume).toHaveBeenLastCalledWith(1);
    expect(s.dump()[MUSIC_VOL_KEY]).toBe('1');
    expect(new AudioService({ player: p, storage: memory({ [MUSIC_VOL_KEY]: '0' }) }).getVolume()).toBe(0);
  });

  it('notifies subscribers when the mute or the tune changes, even if the status stays the same', () => {
    const p = player(); const a = new AudioService({ player: p, storage: memory() }); const seen = vi.fn(); a.subscribe(seen);
    a.setMuted(true); a.setMuted(false); a.setTrack('bells');
    expect(seen.mock.calls.length).toBeGreaterThanOrEqual(3);
  });
  it('notifies subscribers on every state change', async () => {
    const p = player(); const a = new AudioService({ player: p, storage: memory() }); const seen = vi.fn(); const off = a.subscribe(seen);
    await a.start();
    expect(seen).toHaveBeenCalled();
    off(); a.setVolume(0.5);
    expect(seen).toHaveBeenCalledTimes(1);
  });
});

describe('filePlayer: a real mp3 when it exists, the synthesised tune otherwise', () => {
  it('plays the file when it loads; a missing file (NotSupportedError) falls back to the synth; a blocked play is passed on', async () => {
    const elements: { play: ReturnType<typeof vi.fn>; pause: ReturnType<typeof vi.fn>; src: string }[] = [];
    vi.stubGlobal('Audio', class { loop = false; preload = ''; volume = 0; src = ''; play = vi.fn(async () => {}); pause = vi.fn(); constructor() { elements.push(this as never); } });
    const fallback = player();
    const p = filePlayer('/app/audio/music/', fallback);
    p.setSrc?.('bells');
    await p.play();
    expect(elements[0]!.src).toBe('/app/audio/music/bells.mp3');
    expect(fallback.play).not.toHaveBeenCalled();

    elements[0]!.play.mockImplementation(async () => { throw named('NotSupportedError'); });
    await p.play();
    expect(fallback.play).toHaveBeenCalledTimes(1);

    elements[0]!.play.mockImplementation(async () => { throw named('NotAllowedError'); });
    p.setSrc?.('bells');
    await expect(p.play()).rejects.toMatchObject({ name: 'NotAllowedError' });
    expect(fallback.play).toHaveBeenCalledTimes(1);
  });
});
