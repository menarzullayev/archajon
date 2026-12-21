import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import postgres from 'postgres';
import { reapStaleTestPg } from '@archajon/shared/testing/reap-pg';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    migrateUrl: string;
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

/** Throwaway PostgreSQL on a random port with an EMPTY database; the migrator tests apply migrations themselves. */
export default async function setup(project: TestProject) {
  reapStaleTestPg(); // drop datadirs orphaned by a killed previous run before starting a new one
  const dir = mkdtempSync(join(tmpdir(), 'archajon-pg-'));
  const port = await freePort();
  const adminPassword = randomBytes(12).toString('hex');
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
    project.provide('migrateUrl', `postgres://postgres:${adminPassword}@127.0.0.1:${port}/archajon`);
  } catch (e) {
    await stop();
    rmSync(dir, { recursive: true, force: true });
    throw e;
  }
  return async () => {
    // Windows: pg_ctl stop can fail while sibling suites hold the machine busy (pg_ctl timeout, file locks). Retry, then force, never fail the run on teardown.
    for (const mode of ['fast', 'fast', 'immediate']) {
      try {
        if (pgCtl) ctl('-m', mode, '-w', 'stop');
        else await pg.stop();
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  };
}
