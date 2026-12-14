import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EventSchemas, type EventTopic } from '../src/index.js';
import { read, ROOT, tsFiles } from './helpers.js';

const TOPICS = Object.keys(EventSchemas) as EventTopic[];
const services = readdirSync(join(ROOT, 'services'), { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== 'node_modules').map((d) => d.name);
const srcFiles = services.flatMap((s) => { try { return tsFiles(`services/${s}/src`); } catch { return []; } });
const sqlFiles = readdirSync(join(ROOT, 'packages/db/migrations')).filter((f) => f.endsWith('.sql')).map((f) => `packages/db/migrations/${f}`);

/** A producer writes the topic with emit(tx, 'topic', ...) or `insert into <schema>.outbox ... values ('topic', ...)`. */
const PRODUCE = /(?:emit\(\s*\w+,\s*|outbox\s*\(topic, payload\)\s*values\s*\(\s*)'([^']+)'/g;
const producers = new Map<string, string[]>();
for (const f of [...srcFiles, ...sqlFiles]) for (const m of read(f).matchAll(PRODUCE)) producers.set(m[1]!, [...(producers.get(m[1]!) ?? []), f]);
// a consumer reacts to a topic: `topic === 'x'` or `case 'x'` inside a service
const consumers = new Map<string, string[]>();
for (const f of srcFiles) for (const m of read(f).matchAll(/topic === '([^']+)'/g)) consumers.set(m[1]!, [...(consumers.get(m[1]!) ?? []), f]);

/** Topics that are declared but have no producer yet. Every entry needs the reason and must stay true (checked below). */
const NO_PRODUCER: Partial<Record<EventTopic, string>> = {
  'job.requested.v1': 'declared but nothing writes it: no service or migration emits a job request, and the worker (runner.ts) only emits job.finished.v1; costs.ts borrows its payload type. Open item: decide who creates jobs (API or a db function) and emit it',
};
/** Topics written but intentionally not consumed by any service. */
const NO_CONSUMER: Partial<Record<EventTopic, string>> = {
  'user.registered.v1': 'audit/analytics stream; no service reacts yet',
  'tree.created.v1': 'audit/analytics stream; no service reacts yet',
  'points.changed.v1': 'audit/analytics stream; the balance is read from the ledger, not from events',
  'payment.paid.v1': 'audit/analytics stream; the paid payment is already applied inside the ledger transaction',
  'user.deletion_requested.v1': 'deletion runs on the scheduler (core.process_due_deletions in worker/scheduler.ts) over core.deletion_requests, not on the event; the event is the audit trail',
  'job.requested.v1': 'no producer yet (see NO_PRODUCER)',
};

describe('event wiring: every topic has a producer and a consumer in services/*', () => {
  it('the scan really finds producers and consumers (guards against a regex that matches nothing)', () => {
    expect(srcFiles.length).toBeGreaterThan(30);
    expect(sqlFiles.length).toBeGreaterThan(10);
    expect(producers.size).toBeGreaterThanOrEqual(10);
    expect(consumers.size).toBeGreaterThanOrEqual(5);
  });
  it('every topic written anywhere is registered in EventSchemas (no unversioned or unknown topic in code or migrations)', () => {
    expect([...producers.keys()].filter((t) => !(t in EventSchemas))).toEqual([]);
    expect([...consumers.keys()].filter((t) => !(t in EventSchemas))).toEqual([]);
  });
  it('every topic has a producer, unless it is on the NO_PRODUCER allow-list', () => {
    expect(TOPICS.filter((t) => !producers.has(t) && !(t in NO_PRODUCER))).toEqual([]);
  });
  it('every topic has a consumer, unless it is on the NO_CONSUMER allow-list', () => {
    expect(TOPICS.filter((t) => !consumers.has(t) && !(t in NO_CONSUMER))).toEqual([]);
  });
  it('the allow-lists are not stale: a listed topic really has no producer / no consumer, and every entry has a reason', () => {
    for (const [t, why] of Object.entries(NO_PRODUCER)) { expect(producers.has(t), `${t} now has a producer: remove it from NO_PRODUCER`).toBe(false); expect(why.length).toBeGreaterThan(20); }
    for (const [t, why] of Object.entries(NO_CONSUMER)) { expect(consumers.has(t), `${t} now has a consumer: remove it from NO_CONSUMER`).toBe(false); expect(why.length).toBeGreaterThan(20); }
    for (const t of [...Object.keys(NO_PRODUCER), ...Object.keys(NO_CONSUMER)]) expect(t in EventSchemas, t).toBe(true);
  });
});
