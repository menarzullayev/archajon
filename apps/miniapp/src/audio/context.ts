// The one Web Audio context of the app, made on first use (sound effects and the music share it). Null without Web Audio.
let ctx: AudioContext | null | undefined;

export function audioContext(): AudioContext | null {
  if (ctx === undefined) {
    const g = globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    const C = g.AudioContext ?? g.webkitAudioContext;
    try { ctx = C ? new C() : null; } catch { ctx = null; }
  }
  return ctx;
}
