import { store } from '../state/storage.ts';

export const MUTE_KEY = 'archajon.muted';

export interface Player { play(): Promise<void> | void; pause(): void }
export interface AudioDeps { player: Player; storage?: Pick<typeof store, 'get' | 'set'> }

/**
 * Background music, on by default (ARCHA.34). Browsers only allow sound after a user gesture, so `unlock()` (called on the
 * first tap) starts it. The mute choice is persisted and always reachable through the toggle in the shell.
 */
export class AudioService {
  private muted: boolean;
  private unlocked = false;
  private listeners = new Set<() => void>();
  private readonly storage: NonNullable<AudioDeps['storage']>;
  constructor(private readonly deps: AudioDeps) {
    this.storage = deps.storage ?? store;
    this.muted = this.storage.get(MUTE_KEY) === '1';
  }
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
}

/** The real player: a looping <audio>. The music file is not in the repo yet (licence: owner checks), play() failing is silent. */
export function htmlPlayer(src: string): Player {
  const el = new Audio(src);
  el.loop = true; el.preload = 'none'; el.volume = 0.5;
  return { play: () => el.play(), pause: () => el.pause() };
}
