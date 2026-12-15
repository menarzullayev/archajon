import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { FUNNEL_EVENT_NAMES, FunnelEvents, funnelEventName } from '../src/index.js';
import { breakingChanges } from './breaking.js';
import { readSnapshot, snapshotPath, UPDATE, writeSnapshot } from './snapshot.js';
import { ROOT } from './helpers.js';

const current = Object.fromEntries(FUNNEL_EVENT_NAMES.map((n) => [funnelEventName(n), z.toJSONSchema(FunnelEvents[n])]));
const samples = JSON.parse(readFileSync(join(ROOT, 'docs/shared/funnel-samples.json'), 'utf8')) as Record<string, { valid: unknown[]; invalid: unknown[] }>;
const SNAP = 'funnel.schema.json';
const snap = readSnapshot<Record<string, unknown>>(SNAP);

describe('funnel events (ARCHA.32): the eight events of the first-start funnel', () => {
  it('are exactly the events the owner listed, each stored as <name>.v1', () => {
    expect([...FUNNEL_EVENT_NAMES].sort()).toEqual(['age_band', 'consent_given', 'first_share', 'language_changed', 'miniapp_opened', 'notifications_opt_out', 'start_pressed', 'tree_created']);
    expect(funnelEventName('start_pressed')).toBe('start_pressed.v1');
    for (const n of FUNNEL_EVENT_NAMES) expect(funnelEventName(n), n).toMatch(/^[a-z_]{3,40}\.v[0-9]{1,3}$/);   // the database function accepts exactly this shape
  });
  it('carry no personal data: every schema is strict (an unknown prop such as a name or a user id is rejected)', () => {
    for (const n of FUNNEL_EVENT_NAMES) {
      expect(FunnelEvents[n].safeParse({ userId: 1 }).success, n).toBe(false);
      expect(FunnelEvents[n].safeParse({ firstName: 'Ali' }).success, n).toBe(false);
    }
  });
  it('every sample: valid ones parse, invalid ones are rejected, and no event is missing samples', () => {
    for (const n of FUNNEL_EVENT_NAMES) {
      const s = samples[funnelEventName(n)];
      expect(s?.valid.length, `${n} valid`).toBeGreaterThan(0);
      for (const p of s!.valid) expect(FunnelEvents[n].safeParse(p).success, `${n} valid ${JSON.stringify(p)}`).toBe(true);
      for (const p of s!.invalid) expect(FunnelEvents[n].safeParse(p).success, `${n} invalid ${JSON.stringify(p)}`).toBe(false);
    }
    expect(Object.keys(samples).filter((k) => k !== 'note' && !(k in current))).toEqual([]);
  });
  it('start_pressed accepts only plain / deep_link / referral; language_changed only a known language; age_band only the four bands', () => {
    expect(FunnelEvents.start_pressed.safeParse({ source: 'ad' }).success).toBe(false);
    expect(FunnelEvents.language_changed.safeParse({ lang: 'xx' }).success).toBe(false);
    expect(FunnelEvents.age_band.safeParse({ band: '12' }).success).toBe(false);
  });
});

describe('funnel events: committed JSON-schema snapshot (docs/shared/funnel.schema.json)', () => {
  it('no event of the snapshot was removed or renamed', () => {
    if (!snap) return;
    expect(Object.keys(snap).filter((t) => !(t in current)), 'removed events: keep them, or retire them in a reviewed change').toEqual([]);
  });
  it('no schema changed in a breaking way: a breaking change must be a NEW .vN name', () => {
    if (!snap) return;
    const bad = Object.keys(current).filter((t) => t in snap).flatMap((t) => breakingChanges(snap[t], current[t]).map((r) => `${t} ${r}`));
    expect(bad, 'introduce <name>.v<N+1> instead of changing the old event').toEqual([]);
  });
  it('code and snapshot are identical (run with SHARED_SNAPSHOT_UPDATE=1 after a reviewed, non-breaking change)', () => {
    if (UPDATE) {
      const breaking = snap ? Object.keys(current).filter((t) => t in snap).flatMap((t) => breakingChanges(snap[t], current[t])) : [];
      if (breaking.length) throw new Error(`refusing to update the snapshot: ${breaking.join('; ')}`);
      writeSnapshot(SNAP, current);
      return;
    }
    expect(snap, `${snapshotPath(SNAP)} is missing: run with SHARED_SNAPSHOT_UPDATE=1`).not.toBeNull();
    expect(current).toEqual(snap);
  });
});
