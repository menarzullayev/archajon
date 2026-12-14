import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type postgres from 'postgres';
import type { WorkerConfig } from '../src/config.js';
import type { Ports } from '../src/ports.js';

export function mediaDir() {
  const dir = mkdtempSync(join(tmpdir(), 'archajon-media-'));
  mkdirSync(join(dir, 'inputs'));
  mkdirSync(join(dir, 'out'));
  return dir;
}

export const config = (dir: string, workerId: string, o: Partial<WorkerConfig> = {}): WorkerConfig => ({
  databaseUrl: '', maintenanceUrls: {}, mediaDir: dir, port: 0, concurrency: 2, lockSeconds: 600, pollMs: 50, backoffBaseSeconds: 30,
  workerId, inputMaxAgeMs: 24 * 3600_000, ...o,
});

export type Calls = { llm: unknown[]; image: unknown[]; video: unknown[]; greeting: unknown[] };

/** Fake ports; `fail` makes every port throw. Never touches the network or a browser. */
export function fakePorts(o: { fail?: string; llmDelayMs?: number } = {}): { ports: Ports; calls: Calls } {
  const calls: Calls = { llm: [], image: [], video: [], greeting: [] };
  const maybeFail = () => { if (o.fail) throw new Error(o.fail); };
  const ports: Ports = {
    llm: { generate: async (r) => { calls.llm.push(r); if (o.llmDelayMs) await new Promise((x) => setTimeout(x, o.llmDelayMs)); maybeFail(); return { text: `poem for ${r.prompt}` }; } },
    image: { generate: async (r) => { calls.image.push(r); maybeFail(); return { bytes: Buffer.from('PNGDATA'), ext: 'png' as const }; } },
    video: { generate: async (r) => { calls.video.push(r); maybeFail(); return { bytes: Buffer.from('MP4DATA') }; } },
    greeting: { render: async (r) => { calls.greeting.push(r); maybeFail(); writeFileSync(r.outPath, 'MP4'); return { frames: 180, fps: 30 }; } },
  };
  return { ports, calls };
}

let seq = 0;
export async function enqueue(sql: postgres.Sql, kind: string, params: unknown, o: { maxAttempts?: number; userId?: number } = {}) {
  const [row] = await sql<{ id: string }[]>`
    insert into jobs.jobs (user_id, kind, params, max_attempts, idempotency_key)
    values (${o.userId ?? 4242}, ${kind}, ${sql.json(params as postgres.JSONValue)}, ${o.maxAttempts ?? 3}, ${`t-${Date.now()}-${++seq}`})
    returning id`;
  return row!.id;
}

export const getJob = async (sql: postgres.Sql, id: string) => (await sql`select * from jobs.jobs where id = ${id}`)[0]!;
export const outbox = (sql: postgres.Sql) => sql`select * from jobs.outbox order by id`;

/** The smallest bytes that the upload scanner accepts as a JPEG (magic bytes + a little body). */
export const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), Buffer.from('JFIF fake picture body')]);
