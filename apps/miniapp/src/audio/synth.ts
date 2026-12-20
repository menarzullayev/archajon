import type { Player, Track } from './audio.ts';
import { audioContext } from './context.ts';
import { type Note, scheduleNotes } from './notes.ts';
import { TUNE_SECONDS, TUNES } from './tunes.ts';

const LOOKAHEAD = 4;   // seconds of notes queued ahead of the clock
const TICK_MS = 1000;  // how often the queue is topped up (paused with the tab)

/**
 * Plays the synthesised tune as an endless loop. The notes are queued a few seconds ahead on the live AudioContext, one loop after
 * another, so the tune repeats exactly (every note of a loop sits at a fixed offset from the loop start). Scheduling in small steps
 * keeps the main thread light; an offline render of the whole loop stalled the page on open.
 * play() rejects with NotAllowedError while the context is suspended (the browser wants a tap), so the service shows the chip.
 */
export function synthPlayer(): Player {
  let track: Track = 'winter-night';
  let volume = 0.35;
  let out: GainNode | null = null;       // the volume, one per context
  let session: GainNode | null = null;   // the notes of one play; disconnecting it silences what is queued
  let timer: ReturnType<typeof setInterval> | null = null;
  let notes: Note[] = [];
  let ctxStart = 0, loop = 0, idx = 0;   // loop = which repetition, idx = the next note of that repetition
  const top = (c: AudioContext) => {
    if (!session || notes.length === 0) return;
    const horizon = c.currentTime + LOOKAHEAD;
    for (;;) {
      if (idx >= notes.length) { loop++; idx = 0; }
      const n = notes[idx]!;
      const when = ctxStart + loop * TUNE_SECONDS + n.at;
      if (when >= horizon) return;
      scheduleNotes(c, session, [{ ...n, at: 0 }], when);
      idx++;
    }
  };
  const stop = () => {
    if (timer != null) { clearInterval(timer); timer = null; }
    session?.disconnect(); session = null;
  };
  return {
    async play() {
      if (timer != null) return;
      const c = audioContext();
      if (!c) throw new Error('no-web-audio');
      if (c.state === 'suspended') { try { await c.resume(); } catch { /* still suspended: checked below */ } }
      if (c.state !== 'running') throw new DOMException('Sound needs a tap first', 'NotAllowedError');
      if (timer != null) return;   // a second play() raced the resume
      out ??= c.createGain();
      out.gain.value = volume;
      out.connect(c.destination);
      session = c.createGain();
      session.connect(out);
      notes = TUNES[track]();
      ctxStart = c.currentTime + 0.1; loop = 0; idx = 0;
      top(c);
      timer = setInterval(() => top(c), TICK_MS);
    },
    pause: stop,
    setSrc(t) { if (t !== track) { stop(); track = t; } },
    setVolume(v) { volume = v; if (out) out.gain.value = v; },
  };
}
