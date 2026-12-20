import { store } from '../state/storage.ts';

export const MUTE_KEY = 'archajon.muted';   // the music (the key predates the split from the sound effects, owner decision 19)
export const TRACK_KEY = 'archajon.track';
export const MUSIC_VOL_KEY = 'archajon.musicVolume';
/** The tunes of the music player (owner decision 19). A real file public/audio/music/<id>.mp3 is preferred when it exists; otherwise the synthesised tune plays (owner decision 103). */
export const TRACKS = ['winter-night', 'bells', 'music-box', 'festive'] as const;
export type Track = (typeof TRACKS)[number];
/** Quiet by default (owner decision 103). */
export const MUSIC_VOLUME_DEFAULT = 0.35;

export interface Player { play(): Promise<void> | void; pause(): void; setSrc?(track: Track): void; setVolume?(v: number): void }
export interface AudioDeps { player: Player; storage?: Pick<typeof store, 'get' | 'set'> }
/** off: muted by the person; idle: not tried yet; playing: really playing; paused: hidden, resumes on return; blocked: the browser refused the sound (the chip); error: the tune could not play. */
export type MusicStatus = 'off' | 'idle' | 'playing' | 'paused' | 'blocked' | 'error';

/** The error name the browser gives when sound needs a tap first. */
export const errName = (e: unknown) => (e as { name?: unknown } | null)?.name;
const clamp = (v: number) => Math.min(1, Math.max(0, v));

/**
 * Background music, on by default (ARCHA.34, owner decision 103). One automatic attempt when the app opens; if the WebView refuses,
 * the status is `blocked` (a chip asks for a tap) and the first tap anywhere starts it once. Pauses while Telegram is hidden and
 * resumes on return only if it was playing. The status says `playing` only after the player really started.
 */
export class AudioService {
  private muted: boolean;
  private track: Track;
  private volume: number;
  private status: MusicStatus = 'idle';
  private gestureUsed = false;
  private resumeOnShow = false;
  private seq = 0;
  private listeners = new Set<() => void>();
  private readonly storage: NonNullable<AudioDeps['storage']>;
  constructor(private readonly deps: AudioDeps) {
    this.storage = deps.storage ?? store;
    this.muted = this.storage.get(MUTE_KEY) === '1';
    const t = this.storage.get(TRACK_KEY);
    this.track = (TRACKS as readonly string[]).includes(t ?? '') ? (t as Track) : TRACKS[0];
    const v = this.storage.get(MUSIC_VOL_KEY);
    this.volume = v == null ? MUSIC_VOLUME_DEFAULT : clamp(Number(v) || 0);
    deps.player.setSrc?.(this.track);
    deps.player.setVolume?.(this.volume);
    if (this.muted) this.status = 'off';
  }
  getTrack = () => this.track;
  isMuted = () => this.muted;
  getVolume = () => this.volume;
  getStatus = () => this.status;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private emit() { this.listeners.forEach((f) => f()); }
  private set(s: MusicStatus) { if (s !== this.status) { this.status = s; this.emit(); } }

  /** Plays now (synchronously up to the player call, so it counts as the gesture when called from a tap). A superseded attempt does nothing. */
  private async run(): Promise<void> {
    const id = ++this.seq;
    if (this.muted) { this.deps.player.pause(); this.set('off'); return; }
    try {
      await this.deps.player.play();
      if (id !== this.seq) { this.deps.player.pause(); return; }   // paused or switched while it was starting
      this.set('playing');
    } catch (e) {
      if (id !== this.seq) return;
      this.set(errName(e) === 'NotAllowedError' ? 'blocked' : 'error');
    }
  }

  /** The app opened: one automatic attempt. */
  start(): Promise<void> { return this.run(); }
  /** The first tap anywhere, once, only while the browser has refused the sound. */
  gesture(): void {
    if (this.gestureUsed || this.muted || (this.status !== 'blocked' && this.status !== 'idle')) return;
    this.gestureUsed = true;
    void this.run();
  }
  /** The chip: an explicit tap, always tries. */
  enable(): void { void this.run(); }
  toggle() { this.setMuted(!this.muted); }
  setMuted(m: boolean) { this.muted = m; this.storage.set(MUTE_KEY, m ? '1' : '0'); this.emit(); void this.run(); }
  /** Picks a tune; choosing one also turns the music on. */
  setTrack(t: Track) { this.track = t; this.storage.set(TRACK_KEY, t); this.deps.player.setSrc?.(t); this.muted = false; this.storage.set(MUTE_KEY, '0'); this.emit(); void this.run(); }
  setVolume(v: number) { this.volume = clamp(v); this.storage.set(MUSIC_VOL_KEY, String(this.volume)); this.deps.player.setVolume?.(this.volume); this.emit(); }
  /** Telegram or the tab went to the background. */
  hidden(): void {
    if (this.status !== 'playing') return;
    this.resumeOnShow = true; this.seq++;
    this.deps.player.pause(); this.set('paused');
  }
  /** Back in front: resume only if it was playing before. */
  visible(): void {
    if (!this.resumeOnShow) return;
    this.resumeOnShow = false;
    void this.run();
  }
}

/**
 * The real player: a looping file when public/audio/music/<track>.mp3 exists, otherwise the synthesised tune (`fallback`).
 * A missing file is detected by the browser's NotSupportedError on play(); a blocked play() is passed on unchanged.
 */
export function filePlayer(base: string, fallback: Player): Player {
  const el = new Audio();
  el.loop = true; el.preload = 'none'; el.volume = MUSIC_VOLUME_DEFAULT;
  let useFile = true;
  return {
    async play() {
      if (useFile) {
        try { await el.play(); return; } catch (e) { if (errName(e) !== 'NotSupportedError') throw e; useFile = false; }
      }
      return fallback.play();
    },
    pause() { el.pause(); fallback.pause(); },
    setSrc(t) { useFile = true; el.src = `${base}${t}.mp3`; fallback.setSrc?.(t); },
    setVolume(v) { el.volume = v; fallback.setVolume?.(v); },
  };
}
