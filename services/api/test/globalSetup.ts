import { applyMigrationFile } from '../../../packages/db/src/migrate.js';
import { spawn } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import postgres from 'postgres';
import { reapStaleTestPg } from '@archajon/shared/testing/reap-pg';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    adminUrl: string;
    coreUrl: string;
    ledgerUrl: string;
  }
}

/** stdio is ignored on purpose: the long-lived postgres child would keep inherited pipes open and the promise would never settle. */
const run = (cmd: string, args: string[]) =>
  new Promise<void>((res, rej) => {
    const p = spawn(cmd, args, { stdio: 'ignore', windowsHide: true });
    p.once('error', rej);
    p.once('exit', (code) => (code === 0 ? res() : rej(new Error(`${cmd} exited with ${code}`))));
  });
const MIGRATIONS = resolve(import.meta.dirname, '../../../packages/db/migrations');
/** Parallel test workers (vitest.config.ts maxWorkers uses the same number). */
export const WORKERS = Number(process.env.API_TEST_WORKERS ?? 6);

function freePort(): Promise<number> {
  return new Promise((res, rej) => {
    const s = createServer();
    s.once('error', rej);
    s.listen(0, '127.0.0.1', () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => res(port));
    });
  });
}

/**
 * embedded-postgres.start() spawns postgres.exe directly, which Windows refuses from an elevated (Administrator) shell.
 * pg_ctl drops the privileges itself, so we start/stop the cluster through the pg_ctl shipped with the same binaries.
 */
async function pgCtl(): Promise<string> {
  const ep = createRequire(import.meta.url).resolve('embedded-postgres');
  const pkg = `@embedded-postgres/${process.platform === 'win32' ? 'windows' : process.platform}-${process.arch}`;
  const mod = (await import(pathToFileURL(createRequire(ep).resolve(pkg)).href)) as { pg_ctl: string };
  return mod.pg_ctl;
}

/** Throwaway PostgreSQL on a random local port with ALL migrations applied; tests connect as the non-superuser archajon_core. */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  reapStaleTestPg(); // drop datadirs orphaned by a killed previous run before starting a new one
  const dir = await mkdtemp(join(tmpdir(), 'archajon-api-pg-'));
  const port = await freePort();
  const adminPw = 'admin-test-pw';
  const pg = new EmbeddedPostgres({ databaseDir: dir, port, user: 'postgres', password: adminPw, persistent: false });
  await pg.initialise();
  const ctl = await pgCtl();
  await run(ctl, ['start', '-w', '-t', '90', '-D', dir, '-l', join(dir, 'server.log'), '-o', `-p ${port} -c listen_addresses=127.0.0.1`]);

  const boot = postgres(`postgres://postgres:${adminPw}@127.0.0.1:${port}/postgres`, { max: 1, onnotice: () => {} });
  await boot.unsafe("create database archajon encoding 'UTF8' template template0 lc_collate 'C' lc_ctype 'C'");
  await boot.end();

  const admin = postgres(`postgres://postgres:${adminPw}@127.0.0.1:${port}/archajon`, { max: 1, onnotice: () => {} });
  const files = (await readdir(MIGRATIONS)).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files) await applyMigrationFile(admin, await readFile(join(MIGRATIONS, f), 'utf8'));
  await admin.unsafe(`alter role archajon_core password 'core-test-pw'`);
  await admin.unsafe(`alter role archajon_ledger password 'ledger-test-pw'`);
  await admin.end();
  // one copy of the migrated database per vitest worker, so test files run in parallel without sharing tables (helpers.ts picks by VITEST_POOL_ID)
  const copier = postgres(`postgres://postgres:${adminPw}@127.0.0.1:${port}/postgres`, { max: 1, onnotice: () => {} });
  for (let w = 1; w <= WORKERS; w++) await copier.unsafe(`create database archajon_w${w} template archajon`);
  await copier.end();

  project.provide('adminUrl', `postgres://postgres:${adminPw}@127.0.0.1:${port}/archajon`);
  project.provide('coreUrl', `postgres://archajon_core:core-test-pw@127.0.0.1:${port}/archajon`);
  project.provide('ledgerUrl', `postgres://archajon_ledger:ledger-test-pw@127.0.0.1:${port}/archajon`);

  return async () => {
    await run(ctl, ['stop', '-m', 'immediate', '-w', '-D', dir]).catch(() => {});
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  };
}
