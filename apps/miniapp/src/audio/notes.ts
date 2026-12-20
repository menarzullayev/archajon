// One synthesised note, shared by the sound effects (sfx.ts) and the music tunes (tunes.ts, rendered offline).
export type Note = { f: number; at: number; len: number; type?: OscillatorType; gain?: number; to?: number };

/** The part of a (real or offline) AudioContext that notes need. */
export type NoteSink = {
  currentTime: number;
  createOscillator: () => OscillatorNode;
  createGain: () => GainNode;
};

/** Schedules each note on `dest` from `t0`: a short attack, an exponential decay. Returns how many notes were scheduled. */
export function scheduleNotes(c: NoteSink, dest: AudioNode, notes: Note[], t0: number): number {
  for (const n of notes) {
    const o = c.createOscillator(); const g = c.createGain();
    o.type = n.type ?? 'sine'; o.frequency.setValueAtTime(n.f, t0 + n.at);
    if (n.to) o.frequency.exponentialRampToValueAtTime(n.to, t0 + n.at + n.len);
    g.gain.setValueAtTime(0.0001, t0 + n.at);
    g.gain.exponentialRampToValueAtTime(n.gain ?? 0.08, t0 + n.at + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + n.at + n.len);
    o.connect(g); g.connect(dest); o.start(t0 + n.at); o.stop(t0 + n.at + n.len + 0.02);
  }
  return notes.length;
}
