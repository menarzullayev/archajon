import { applyMigrationFile } from '../../../packages/db/src/migrate.js';
import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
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
    jobsUrl: string;
    botUrl: string;
    analyticsUrl: string;
  }
}

async function findPgCtl(): Promise<string> {
  const req = createRequire(createRequire(import.meta.url).resolve('embedded-postgres'));
  const pkg = `@embedded-postgres/${process.platform === 'win32' ? 'windows' : process.platform}-${process.arch}`;
  return ((await import(pathToFileURL(req.resolve(pkg)).href)) as { pg_ctl: string }).pg_ctl;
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

/** ONE throwaway PostgreSQL with ALL repo migrations; every service connects with its own non-superuser role (as in production). */
export default async function setup(project: TestProject) {
  reapStaleTestPg(); // drop datadirs orphaned by a killed previous run before starting a new one
  const dir = mkdtempSync(join(tmpdir(), 'archajon-flows-pg-'));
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
    const conn = (database: string) => postgres({ host: '127.0.0.1', port, user: 'postgres', password: adminPassword, database, max: 1, onnotice: () => {} });
    const boot = conn('postgres');
    await boot.unsafe("create database archajon encoding 'UTF8' template template0 lc_collate 'C' lc_ctype 'C'");
    await boot.end();
    const admin = conn('archajon');
    const migDir = resolve(import.meta.dirname, '../../../packages/db/migrations');
    for (const f of readdirSync(migDir).filter((n) => n.endsWith('.sql')).sort()) await applyMigrationFile(admin, readFileSync(join(migDir, f), 'utf8'));
    for (const role of ['core', 'ledger', 'jobs', 'bot', 'analytics']) await admin.unsafe(`alter role archajon_${role} password '${rolePassword}'`);
    await admin.end();
    const url = (role: string) => `postgres://archajon_${role}:${rolePassword}@127.0.0.1:${port}/archajon`;
    for (const r of ['core', 'ledger', 'jobs', 'bot', 'analytics'] as const) project.provide(`${r}Url`, url(r));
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
