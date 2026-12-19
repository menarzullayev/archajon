import { useSyncExternalStore } from 'react';
import { store } from '../state/storage.ts';

// Sound effects (owner decision 19, 2026-12-19): separate from the music, switched by the "Ovoz" button. They are synthesised with
// Web Audio (no files, nothing to license), quiet and short. Without an AudioContext (old WebView, tests) every call is a no-op.
export const SFX_KEY = 'archajon.sfxMuted';

type Ctx = Pick<AudioContext, 'currentTime' | 'destination' | 'createOscillator' | 'createGain' | 'resume' | 'state'>;
type Note = { f: number; at: number; len: number; type?: OscillatorType; gain?: number; to?: number };

export class Sfx {
  private muted: boolean;
  private ctx: Ctx | null = null;
  private listeners = new Set<() => void>();
  constructor(private readonly storage: Pick<typeof store, 'get' | 'set'> = store, private readonly makeCtx: () => Ctx | null = defaultCtx) {
    this.muted = storage.get(SFX_KEY) === '1';
  }
  isMuted = () => this.muted;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  setMuted(m: boolean) { this.muted = m; this.storage.set(SFX_KEY, m ? '1' : '0'); this.listeners.forEach((f) => f()); }
  toggle() { this.setMuted(!this.muted); if (!this.muted) this.tap(); }
  /** Plays notes now; returns how many were scheduled (0 when muted or no audio). */
  play(notes: Note[]): number {
    if (this.muted) return 0;
    this.ctx ??= this.makeCtx();
    const c = this.ctx;
    if (!c) return 0;
    if (c.state === 'suspended') void c.resume().catch(() => {});
    const t0 = c.currentTime;
    for (const n of notes) {
      const o = c.createOscillator(); const g = c.createGain();
      o.type = n.type ?? 'sine'; o.frequency.setValueAtTime(n.f, t0 + n.at);
      if (n.to) o.frequency.exponentialRampToValueAtTime(n.to, t0 + n.at + n.len);
      g.gain.setValueAtTime(0.0001, t0 + n.at);
      g.gain.exponentialRampToValueAtTime(n.gain ?? 0.08, t0 + n.at + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + n.at + n.len);
      o.connect(g); g.connect(c.destination); o.start(t0 + n.at); o.stop(t0 + n.at + n.len + 0.02);
    }
    return notes.length;
  }
  /** A soft glass tick: a button or an empty place was pressed. */
  tap = () => this.play([{ f: 1760, at: 0, len: 0.07, type: 'triangle', gain: 0.05 }]);
  /** A friend's bauble lands: a small bell chord. */
  chime = () => this.play([{ f: 1318.5, at: 0, len: 0.5 }, { f: 1975.5, at: 0.06, len: 0.45, gain: 0.05 }, { f: 2637, at: 0.12, len: 0.4, gain: 0.035 }]);
  /** Sparkles: a quick rising glissando. */
  sparkle = () => this.play([{ f: 2200, at: 0, len: 0.18, type: 'triangle', gain: 0.03, to: 4400 }, { f: 3300, at: 0.08, len: 0.16, type: 'triangle', gain: 0.025, to: 5200 }]);
}

function defaultCtx(): Ctx | null {
  const C = (globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
    ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  try { return C ? new C() : null; } catch { return null; }
}

export const sfx = new Sfx();
export const useSfxMuted = () => useSyncExternalStore(sfx.subscribe, sfx.isMuted);
