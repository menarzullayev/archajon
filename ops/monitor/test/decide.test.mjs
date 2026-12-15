import { describe, expect, it } from 'vitest';
import { decide, emptyState } from '../decide.mjs';

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 15, 6, 0, 0); // after the heartbeat hour
const cfg = { alert: { failAfter: 2, recoverAfter: 2, remindEveryMin: 360, flapWindowMin: 30, flapMax: 3, flapQuietMin: 30, heartbeatHourUtc: 5 } };
const bad = { id: 'x', ok: false, detail: 'boom' };
const good = { id: 'x', ok: true, detail: 'ok' };

// drive the machine minute by minute; returns every queued message with its minute
function run(seq, start = emptyState()) {
  let s = start;
  const out = [];
  seq.forEach((r, i) => {
    const res = decide(s, [r], T0 + i * MIN, cfg);
    s = res.state;
    res.queued.filter((m) => !m.startsWith('💚')).forEach((m) => out.push([i, m]));
    s.outbox = [];
  });
  return { out, s };
}

describe('decide', () => {
  it('alerts only after failAfter consecutive failures, once (dedupe)', () => {
    const { out } = run([good, bad, bad, bad, bad]);
    expect(out).toHaveLength(1);
    expect(out[0][0]).toBe(2);
    expect(out[0][1]).toContain('🔴 archajon: x');
  });

  it('a single blip never alerts', () => {
    expect(run([good, bad, good, bad, good]).out).toHaveLength(0);
  });

  it('sends a recovery after recoverAfter good rounds, with downtime', () => {
    const { out } = run([bad, bad, bad, good, good]);
    expect(out.map(([i]) => i)).toEqual([1, 4]);
    expect(out[1][1]).toContain('🟢');
    expect(out[1][1]).toContain('4 daq');
  });

  it('no recovery message when nothing was alerted', () => {
    expect(run([bad, good, good, good]).out).toHaveLength(0);
  });

  it('reminds every remindEveryMin while still down', () => {
    const { out } = run([...Array(400).fill(bad)]);
    expect(out.map(([i]) => i)).toEqual([1, 361]);
    expect(out[1][1]).toContain('hali ham');
  });

  it('flapping: third outage in the window sends one flapping notice, then goes quiet until stable', () => {
    const seq = [bad, bad, good, good, bad, bad, good, good, bad, bad, good, good, bad, bad, good, good];
    const { out } = run(seq);
    // alerts at 1 and 5, recoveries at 3 and 7; third outage (round 9) is flagged flapping, nothing after
    expect(out.map(([i]) => i)).toEqual([1, 3, 5, 7, 9]);
    expect(out[4][1]).toContain('tebranmoqda');
  });

  it('flapping clears with a recovery once ok for flapQuietMin', () => {
    const seq = [bad, bad, good, good, bad, bad, good, good, bad, bad, ...Array(40).fill(good)];
    const { out } = run(seq);
    const last = out.at(-1);
    expect(last[1]).toContain('🟢');
    expect(last[0]).toBeGreaterThanOrEqual(10 + 29);
  });

  it('mute drops messages but keeps tracking state', () => {
    let s = { ...emptyState(), muteUntil: T0 + 100 * MIN };
    const r1 = decide(s, [bad], T0, cfg);
    const r2 = decide(r1.state, [bad], T0 + MIN, cfg);
    expect(r2.queued).toEqual([]);
    expect(r2.state.checks.x.alerted).toBe(true);
    expect(r2.state.outbox).toEqual([]);
  });

  it('daily heartbeat: once per UTC day, after the hour, lists problems', () => {
    const before = decide(emptyState(), [good], Date.UTC(2026, 11, 15, 4, 59), cfg);
    expect(before.queued).toEqual([]);
    const at = decide(before.state, [good, { id: 'y', ok: true, detail: 'ok', info: '3ms' }], Date.UTC(2026, 11, 15, 5, 0), cfg);
    expect(at.queued).toHaveLength(1);
    expect(at.queued[0]).toContain('2/2');
    expect(at.queued[0]).toContain('y: 3ms');
    expect(decide(at.state, [good], Date.UTC(2026, 11, 15, 9, 0), cfg).queued).toEqual([]);
    expect(decide(at.state, [bad], Date.UTC(2026, 11, 16, 5, 0), cfg).queued[0]).toContain('MUAMMO: x');
  });
});
