import { useSyncExternalStore } from 'react';
import { store } from '../state/storage.ts';
import { audioContext } from './context.ts';
import { type Note, scheduleNotes } from './notes.ts';

// Sound effects (owner decision 19, 2026-12-19): separate from the music, switched by the "Ovoz" button. They are synthesised with
// Web Audio (no files, nothing to license), quiet and short. Without an AudioContext (old WebView, tests) every call is a no-op.
export const SFX_KEY = 'archajon.sfxMuted';
export const SFX_VOL_KEY = 'archajon.sfxVolume';
export const SFX_VOLUME_DEFAULT = 0.8;

type Ctx = Pick<AudioContext, 'currentTime' | 'destination' | 'createOscillator' | 'createGain' | 'resume' | 'state'>;

export class Sfx {
  private muted: boolean;
  private volume: number;
  private ctx: Ctx | null = null;
  private master: GainNode | null = null;
  private listeners = new Set<() => void>();
  constructor(private readonly storage: Pick<typeof store, 'get' | 'set'> = store, private readonly makeCtx: () => Ctx | null = audioContext) {
    this.muted = storage.get(SFX_KEY) === '1';
    const v = storage.get(SFX_VOL_KEY);
    this.volume = v == null ? SFX_VOLUME_DEFAULT : Math.min(1, Math.max(0, Number(v) || 0));
  }
  isMuted = () => this.muted;
  getVolume = () => this.volume;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private emit() { this.listeners.forEach((f) => f()); }
  setMuted(m: boolean) { this.muted = m; this.storage.set(SFX_KEY, m ? '1' : '0'); this.emit(); }
  toggle() { this.setMuted(!this.muted); if (!this.muted) this.tap(); }
  setVolume(v: number) {
    this.volume = Math.min(1, Math.max(0, v)); this.storage.set(SFX_VOL_KEY, String(this.volume));
    if (this.master) this.master.gain.value = this.volume;
    this.emit();
  }
  /** Plays notes now; returns how many were scheduled (0 when muted or no audio). */
  play(notes: Note[]): number {
    if (this.muted) return 0;
    this.ctx ??= this.makeCtx();
    const c = this.ctx;
    if (!c) return 0;
    if (c.state === 'suspended') void c.resume().catch(() => {});
    if (!this.master) { this.master = c.createGain(); this.master.gain.value = this.volume; this.master.connect(c.destination); }
    return scheduleNotes(c, this.master, notes, c.currentTime);
  }
  /** A soft glass tick: a button or an empty place was pressed. */
  tap = () => this.play([{ f: 1760, at: 0, len: 0.07, type: 'triangle', gain: 0.05 }]);
  /** A friend's bauble lands: a small bell chord. */
  chime = () => this.play([{ f: 1318.5, at: 0, len: 0.5 }, { f: 1975.5, at: 0.06, len: 0.45, gain: 0.05 }, { f: 2637, at: 0.12, len: 0.4, gain: 0.035 }]);
  /** Sparkles: a quick rising glissando. */
  sparkle = () => this.play([{ f: 2200, at: 0, len: 0.18, type: 'triangle', gain: 0.03, to: 4400 }, { f: 3300, at: 0.08, len: 0.16, type: 'triangle', gain: 0.025, to: 5200 }]);
  /** An answer is picked: a short wooden pair. */
  answer = () => this.play([{ f: 880, at: 0, len: 0.09, type: 'triangle', gain: 0.05 }, { f: 1320, at: 0.05, len: 0.1, type: 'triangle', gain: 0.04 }]);
  /** The next question: a soft upward breath. */
  next = () => this.play([{ f: 660, at: 0, len: 0.14, type: 'sine', gain: 0.04, to: 990 }]);
  /** A reward is claimed (daily gift, gift points): a bright rising triad. */
  claim = () => this.play([{ f: 659, at: 0, len: 0.25, gain: 0.06 }, { f: 880, at: 0.1, len: 0.25, gain: 0.06 }, { f: 1319, at: 0.2, len: 0.45, gain: 0.05 }]);
  /** A task is done: a single bright ping. */
  task = () => this.play([{ f: 1046.5, at: 0, len: 0.35, gain: 0.07 }]);
  /** A purchase went through: two coin-like taps. */
  purchase = () => this.play([{ f: 1568, at: 0, len: 0.12, type: 'triangle', gain: 0.05 }, { f: 2093, at: 0.07, len: 0.3, type: 'triangle', gain: 0.05 }]);
}

export const sfx = new Sfx();
export const useSfxMuted = () => useSyncExternalStore(sfx.subscribe, sfx.isMuted);
export const useSfxVolume = () => useSyncExternalStore(sfx.subscribe, sfx.getVolume);
