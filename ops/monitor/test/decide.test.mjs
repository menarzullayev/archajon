import { describe, expect, it } from 'vitest';
import { dailyStatus, decide, emptyState } from '../decide.mjs';

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 15, 6, 0, 0); // after the heartbeat hour
const cfg = { alert: { failAfter: 2, recoverAfter: 2, heartbeatHourUtc: 5 } };
const bad = { id: 'db', ok: false, detail: 'connection refused' };
const good = { id: 'db', ok: true, detail: 'ok' };

// drive the machine minute by minute; returns every incident command with its minute
function run(seq, start = emptyState()) {
  let s = start;
  const out = [];
  seq.forEach((r, i) => {
    const res = decide(s, [r], T0 + i * MIN, cfg);
    s = res.state;
    res.queued.filter((c) => c.op === 'resolve' || c.severity !== 'info').forEach((c) => out.push([i, c]));   // the daily report is tested on its own
    s.outbox = [];
  });
  return { out, s };
}

describe('decide: one incident per problem, opened and resolved', () => {
  it('opens after failAfter consecutive failures, then refreshes every 10 minutes (never a second incident)', () => {
    const { out } = run([good, ...Array(14).fill(bad)]);
    expect(out.map(([i]) => i)).toEqual([2, 12]);
    expect(out[0][1]).toMatchObject({ op: 'report', fingerprint: 'check:db', severity: 'critical', service: 'monitor', title: 'Ma\'lumotlar bazasi ishlamayapti' });
  });

  it('a single blip never opens an incident', () => {
    expect(run([bad, good, bad, good, bad]).out).toHaveLength(0);
  });

  it('resolves after recoverAfter good rounds; nothing to resolve when nothing was opened', () => {
    const { out } = run([bad, bad, bad, good, good]);
    expect(out.map(([i, c]) => [i, c.op])).toEqual([[1, 'report'], [4, 'resolve']]);
    expect(out[1][1]).toEqual({ op: 'resolve', fingerprint: 'check:db' });
    expect(run([bad, good, good, good]).out).toHaveLength(0);
  });

  it('a schedule problem uses the worker\'s own fingerprint, so both sides write one incident', () => {
    const sched = { id: 'schedule:core.close_marathons', ok: false, detail: 'statement timeout' };
    const { out } = run([sched, sched]);
    expect(out[0][1]).toMatchObject({ fingerprint: 'schedule:core.close_marathons', severity: 'degraded', title: 'Rejali ish bajarilmadi: core.close_marathons' });
    const money = run([{ id: 'schedule:ledger.run_reconciliation', ok: false, detail: 'x' }, { id: 'schedule:ledger.run_reconciliation', ok: false, detail: 'x' }]).out[0][1];
    expect(money.severity).toBe('critical');
  });

  it('disk and backup are degraded, the public site is critical', () => {
    expect(decide(emptyState(), [{ id: 'disk', ok: false, detail: 'low' }, { id: 'disk', ok: false, detail: 'low' }], T0, { alert: { failAfter: 1, recoverAfter: 2, heartbeatHourUtc: 5 } }).queued[0].severity).toBe('degraded');
    expect(decide(emptyState(), [{ id: 'public-health', ok: false, detail: 'x' }], T0, { alert: { failAfter: 1, recoverAfter: 2, heartbeatHourUtc: 5 } }).queued[0].severity).toBe('critical');
  });

  it('mute drops the commands but keeps tracking state', () => {
    const s = { ...emptyState(), muteUntil: T0 + 100 * MIN };
    const r1 = decide(s, [bad], T0, cfg);
    const r2 = decide(r1.state, [bad], T0 + MIN, cfg);
    expect(r2.queued).toEqual([]);
    expect(r2.state.checks.db.alerted).toBe(true);
    expect(r2.state.outbox).toEqual([]);
  });
});

describe('daily status: green / yellow / red, what is broken on the first line', () => {
  const ok = { id: 'api', ok: true, detail: 'ok' };
  it('all good: 💚, no problem named', () => {
    const d = dailyStatus([good, ok]);
    expect(d.split('\n')[0]).toBe('💚 Archajon — hammasi yaxshi');
    expect(d).toContain('Tekshiruv: 2/2 yaxshi');
  });
  it('a degraded check: 🟡 with the broken thing on the first line, never 💚', () => {
    const d = dailyStatus([good, { id: 'disk', ok: false, detail: '3 GB free' }]);
    expect(d.split('\n')[0]).toBe('🟡 Archajon — pasaygan: disk joyi');
  });
  it('a critical check wins: 🔴', () => {
    const d = dailyStatus([{ id: 'schedule:core.close_marathons', ok: false, detail: 'x' }, { id: 'public-health', ok: false, detail: 'HTTP 502' }]);
    expect(d.split('\n')[0]).toBe('🔴 Archajon — jiddiy: Ommaviy /health');
  });
  it('the daily report is once per UTC day, after the hour, as an info incident', () => {
    const before = decide(emptyState(), [good], Date.UTC(2026, 11, 15, 4, 59), cfg);
    expect(before.queued).toEqual([]);
    const at = decide(before.state, [good, { id: 'port-api', ok: true, detail: 'ok', info: '3ms' }], Date.UTC(2026, 11, 15, 5, 0), cfg);
    expect(at.queued).toHaveLength(1);
    expect(at.queued[0]).toMatchObject({ op: 'report', fingerprint: 'daily:2026-12-15', severity: 'info' });
    expect(at.queued[0].detail).toContain('2/2 yaxshi');
    expect(decide(at.state, [good], Date.UTC(2026, 11, 15, 9, 0), cfg).queued).toEqual([]);
    expect(decide(at.state, [bad], Date.UTC(2026, 11, 16, 5, 0), cfg).queued[0].title).toBe('🔴 Archajon — jiddiy: Ma\'lumotlar bazasi');
  });
});
