import { store } from '../state/storage.ts';

export const MUTE_KEY = 'archajon.muted';   // the music (the key predates the split from the sound effects, owner decision 19)
export const TRACK_KEY = 'archajon.track';
/** The tunes of the music player (owner decision 19). Files: public/audio/music/<id>.mp3, chosen by the owner (licence: owner checks); a missing file is silent. */
export const TRACKS = ['winter-night', 'bells', 'music-box', 'festive'] as const;
export type Track = (typeof TRACKS)[number];

export interface Player { play(): Promise<void> | void; pause(): void; setSrc?(track: Track): void }
export interface AudioDeps { player: Player; storage?: Pick<typeof store, 'get' | 'set'> }

/**
 * Background music, on by default (ARCHA.34). Browsers only allow sound after a user gesture, so `unlock()` (called on the
 * first tap) starts it. The mute choice is persisted and always reachable through the toggle in the shell.
 */
export class AudioService {
  private muted: boolean;
  private track: Track;
  private unlocked = false;
  private listeners = new Set<() => void>();
  private readonly storage: NonNullable<AudioDeps['storage']>;
  constructor(private readonly deps: AudioDeps) {
    this.storage = deps.storage ?? store;
    this.muted = this.storage.get(MUTE_KEY) === '1';
    const t = this.storage.get(TRACK_KEY);
    this.track = (TRACKS as readonly string[]).includes(t ?? '') ? (t as Track) : TRACKS[0];
    deps.player.setSrc?.(this.track);
  }
  getTrack = () => this.track;
  isMuted = () => this.muted;
  isPlaying = () => this.unlocked && !this.muted;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private emit() { this.listeners.forEach((f) => f()); }
  private sync() {
    if (this.isPlaying()) void Promise.resolve(this.deps.player.play()).catch(() => { /* file missing or blocked: stay silent */ });
    else this.deps.player.pause();
  }
  unlock() { if (this.unlocked) return; this.unlocked = true; this.sync(); this.emit(); }
  setMuted(m: boolean) { this.muted = m; this.storage.set(MUTE_KEY, m ? '1' : '0'); this.sync(); this.emit(); }
  toggle() { this.setMuted(!this.muted); }
  /** Picks a tune; choosing one also turns the music on. */
  setTrack(t: Track) { this.track = t; this.storage.set(TRACK_KEY, t); this.deps.player.setSrc?.(t); this.muted = false; this.storage.set(MUTE_KEY, '0'); this.sync(); this.emit(); }
}

/** The real player: a looping <audio>. The music files are not in the repo yet (licence: owner checks), play() failing is silent. */
export function htmlPlayer(base: string): Player {
  const el = new Audio();
  el.loop = true; el.preload = 'none'; el.volume = 0.5;
  return { play: () => el.play(), pause: () => el.pause(), setSrc: (t) => { const playing = !el.paused; el.src = `${base}${t}.mp3`; if (playing) void el.play().catch(() => {}); } };
}
