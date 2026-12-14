import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { EventSchemas, type EventTopic } from '../src/index.js';
import { breakingChanges } from './breaking.js';
import { readSnapshot, snapshotPath, UPDATE, writeSnapshot } from './snapshot.js';
import { ROOT } from './helpers.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const TOPICS = Object.keys(EventSchemas) as EventTopic[];
const current = Object.fromEntries(TOPICS.map((t) => [t, z.toJSONSchema(EventSchemas[t])]));
const samples = JSON.parse(readFileSync(join(ROOT, 'docs/shared/event-samples.json'), 'utf8')) as Record<string, { valid: unknown[]; invalid: unknown[] }>;
const SNAP = 'events.schema.json';
const snap = readSnapshot<Record<string, unknown>>(SNAP);

describe('event contract: topic names carry the version', () => {
  it('every topic is <name>.v<N> with N >= 1 and no leading zero', () => {
    for (const t of TOPICS) expect(t, t).toMatch(/^[a-z]+(_[a-z]+)*(\.[a-z]+(_[a-z]+)*)+\.v[1-9]\d*$/);
  });
  it('there are no two versions of one name without the older one still registered (a v2 never replaces v1 silently)', () => {
    const byName = new Map<string, number[]>();
    for (const t of TOPICS) { const [, name, v] = /^(.*)\.v(\d+)$/.exec(t)!; byName.set(name!, [...(byName.get(name!) ?? []), Number(v)]); }
    for (const [name, vs] of byName) expect([...vs].sort((a, b) => a - b), name).toEqual(vs.map((_, i) => i + 1));
  });
});

describe('event contract: payload samples', () => {
  it('every topic has at least one valid and one invalid sample, and the samples name no unknown topic', () => {
    for (const t of TOPICS) { expect(samples[t]?.valid.length, `${t} valid`).toBeGreaterThan(0); expect(samples[t]?.invalid.length, `${t} invalid`).toBeGreaterThan(0); }
    expect(Object.keys(samples).filter((k) => k !== 'note' && !(k in EventSchemas))).toEqual([]);
  });
  it('every valid sample (an old payload as it was published) still parses with the current schema', () => {
    for (const t of TOPICS) for (const [i, p] of samples[t]!.valid.entries()) expect(EventSchemas[t].safeParse(p).success, `${t} valid#${i}`).toBe(true);
  });
  it('every invalid sample is still rejected (negative test)', () => {
    for (const t of TOPICS) for (const [i, p] of samples[t]!.invalid.entries()) expect(EventSchemas[t].safeParse(p).success, `${t} invalid#${i}`).toBe(false);
  });
});

describe('event contract: committed JSON-schema snapshot (docs/shared/events.schema.json)', () => {
  it('the detector sees every kind of breaking change and lets an optional field through', () => {
    const base = z.toJSONSchema(z.object({ a: z.number().int().min(0).max(10), k: z.enum(['x', 'y']), s: z.string().uuid() }));
    const check = (s: z.ZodType) => breakingChanges(base, z.toJSONSchema(s));
    const a = z.number().int().min(0).max(10); const k = z.enum(['x', 'y']); const s = z.string().uuid();
    expect(check(z.object({ a, k, s, extra: z.string().optional() }))).toEqual([]);
    expect(check(z.object({ a, k, s, extra: z.string() })).join()).toMatch(/became required/);
    expect(check(z.object({ a, k })).join()).toMatch(/property removed/);
    expect(check(z.object({ a: z.string(), k, s })).join()).toMatch(/type/);
    expect(check(z.object({ a: z.number().int().min(1).max(10), k, s })).join()).toMatch(/minimum raised/);
    expect(check(z.object({ a: z.number().int().min(0).max(9), k, s })).join()).toMatch(/maximum lowered/);
    expect(check(z.object({ a, k: z.enum(['x']), s })).join()).toMatch(/enum lost/);
    expect(check(z.object({ a, k, s: z.string() })).join()).toMatch(/format/);
    expect(check(z.object({ a, k, s: z.string().uuid().optional() })).join()).toMatch(/no longer required/);
  });
  it('no topic of the snapshot was removed or renamed', () => {
    if (!snap) return;
    expect(Object.keys(snap).filter((t) => !(t in EventSchemas)), 'removed topics: keep them, or retire them in a reviewed change').toEqual([]);
  });
  it('no schema changed in a breaking way: a breaking change must be a NEW .vN topic', () => {
    if (!snap) return;
    const bad = TOPICS.filter((t) => t in snap).flatMap((t) => breakingChanges(snap[t], current[t]).map((r) => `${t} ${r}`));
    expect(bad, 'introduce <name>.v<N+1> instead of changing the old topic').toEqual([]);
  });
  it('code and snapshot are identical (run with SHARED_SNAPSHOT_UPDATE=1 after a reviewed, non-breaking change)', () => {
    if (UPDATE) {
      const breaking = snap ? TOPICS.filter((t) => t in snap).flatMap((t) => breakingChanges(snap[t], current[t])) : [];
      if (breaking.length) throw new Error(`refusing to update the snapshot: ${breaking.join('; ')}`);
      writeSnapshot(SNAP, current);
      return;
    }
    expect(snap, `${snapshotPath(SNAP)} is missing: run with SHARED_SNAPSHOT_UPDATE=1`).not.toBeNull();
    expect(current).toEqual(snap);
  });
});
