import { applyMigrationFile } from '../../../packages/db/src/migrate.js';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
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
    jobsUrl: string;
    coreUrl: string;
    ledgerUrl: string;
    botUrl: string;
    analyticsUrl: string;
    /** the database owner (setup of other schemas' data only; never what the code under test uses) */
    adminUrl: string;
  }
}

async function findPgCtl(): Promise<string> {
  const req = createRequire(createRequire(import.meta.url).resolve('embedded-postgres'));
  const mod = (await import(pathToFileURL(req.resolve('@embedded-postgres/windows-x64')).href)) as { pg_ctl: string };
  return mod.pg_ctl;
}

function freePort(): Promise<number> {
  return new Promise((res, rej) => {
    const s = createServer();
    s.once('error', rej);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => res(port));
    });
  });
}

/** Throwaway PostgreSQL on a random port with ALL repo migrations applied; tests connect as the non-superuser jobs role. */
export default async function setup(project: TestProject) {
  reapStaleTestPg(); // drop datadirs orphaned by a killed previous run before starting a new one
  const dir = mkdtempSync(join(tmpdir(), 'archajon-pg-'));
  const port = await freePort();
  const adminPassword = randomBytes(12).toString('hex');
  const rolePassword = randomBytes(12).toString('hex');
  const pg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: adminPassword, port, persistent: false, onLog: () => {}, onError: () => {} });
  await pg.initialise();
  // postgres.exe refuses to run under an elevated Windows token; pg_ctl starts it with a restricted token.
  const pgCtl = process.platform === 'win32' ? await findPgCtl() : null;
  const ctl = (...a: string[]) => execFileSync(pgCtl!, ['-D', dir, ...a], { stdio: 'ignore' });
  const stop = () => (pgCtl ? void ctl('-m', 'fast', '-w', 'stop') : pg.stop());
  if (pgCtl) ctl('-o', `-p ${port}`, '-l', join(dir, 'server.log'), '-w', 'start');
  else await pg.start();
  try {
    const conn = (database: string) => postgres({ host: '127.0.0.1', port, user: 'postgres', password: adminPassword, database, max: 1 });
    const boot = conn('postgres');
    await boot.unsafe("create database archajon encoding 'UTF8' template template0 lc_collate 'C' lc_ctype 'C'");
    await boot.end();
    const admin = conn('archajon');
    const migDir = resolve(import.meta.dirname, '../../../packages/db/migrations');
    for (const f of readdirSync(migDir).filter((n) => n.endsWith('.sql')).sort()) {
      await applyMigrationFile(admin, readFileSync(join(migDir, f), 'utf8'));
    }
    for (const role of ['core', 'ledger', 'jobs', 'bot', 'analytics']) {
      await admin.unsafe(`alter role archajon_${role} password '${rolePassword}'`);
    }
    await admin.end();
    // one copy of the migrated database per vitest worker: test files run in parallel without sharing tables (test/inject.ts picks the copy)
    const copier = conn('postgres');
    for (let w = 1; w <= Number(process.env.WORKER_TEST_WORKERS ?? 6); w++) await copier.unsafe(`create database archajon_w${w} template archajon`);
    await copier.end();
    const url = (role: string) => `postgres://archajon_${role}:${rolePassword}@127.0.0.1:${port}/archajon`;
    project.provide('jobsUrl', url('jobs'));
    project.provide('coreUrl', url('core'));
    project.provide('ledgerUrl', url('ledger'));
    project.provide('botUrl', url('bot'));
    project.provide('analyticsUrl', url('analytics'));
    project.provide('adminUrl', `postgres://postgres:${adminPassword}@127.0.0.1:${port}/archajon`);
  } catch (e) {
    await stop();
    rmSync(dir, { recursive: true, force: true });
    throw e;
  }
  return async () => {
    await stop();
    rmSync(dir, { recursive: true, force: true });
  };
}
