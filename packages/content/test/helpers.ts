import { applyMigrationFile } from '../../db/src/migrate.js';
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

const MIGRATIONS = resolve(import.meta.dirname, '../../db/migrations');

const run = (cmd: string, args: string[]) =>
  new Promise<void>((res, rej) => {
    const p = spawn(cmd, args, { stdio: 'ignore', windowsHide: true });
    p.once('error', rej);
    p.once('exit', (code) => (code === 0 ? res() : rej(new Error(`${cmd} exited with ${code}`))));
  });

const freePort = () =>
  new Promise<number>((res, rej) => {
    const s = createServer();
    s.once('error', rej);
    s.listen(0, '127.0.0.1', () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => res(port));
    });
  });

/** Starts via pg_ctl (not postgres.exe directly) so it also works from an elevated Windows shell; same approach as services/api. */
async function pgCtl(): Promise<string> {
  const ep = createRequire(import.meta.url).resolve('embedded-postgres');
  const pkg = `@embedded-postgres/${process.platform === 'win32' ? 'windows' : process.platform}-${process.arch}`;
  const mod = (await import(pathToFileURL(createRequire(ep).resolve(pkg)).href)) as { pg_ctl: string };
  return mod.pg_ctl;
}

export interface ThrowawayDb {
  sql: postgres.Sql;
  stop: () => Promise<void>;
}

/** Throwaway PostgreSQL with every packages/db migration applied in order. */
export async function startDb(): Promise<ThrowawayDb> {
  reapStaleTestPg(); // drop datadirs orphaned by a killed previous run before starting a new one
  const dir = await mkdtemp(join(tmpdir(), 'archajon-content-pg-'));
  const port = await freePort();
  const pw = 'content-test-pw';
  const pg = new EmbeddedPostgres({ databaseDir: dir, port, user: 'postgres', password: pw, persistent: false });
  await pg.initialise();
  const ctl = await pgCtl();
  await run(ctl, ['start', '-w', '-t', '90', '-D', dir, '-l', join(dir, 'server.log'), '-o', `-p ${port} -c listen_addresses=127.0.0.1`]);
  const boot = postgres(`postgres://postgres:${pw}@127.0.0.1:${port}/postgres`, { max: 1, onnotice: () => {} });
  await boot.unsafe('create database archajon encoding \'UTF8\' template template0 lc_collate \'C\' lc_ctype \'C\'');
  await boot.end();
  const sql = postgres(`postgres://postgres:${pw}@127.0.0.1:${port}/archajon`, { max: 1, onnotice: () => {} });
  const files = (await readdir(MIGRATIONS)).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files) await applyMigrationFile(sql, await readFile(join(MIGRATIONS, f), 'utf8'));
  return {
    sql,
    stop: async () => {
      await sql.end().catch(() => {});
      await run(ctl, ['stop', '-m', 'immediate', '-w', '-D', dir]).catch(() => {});
      await rm(dir, { recursive: true, force: true }).catch(() => {});
    },
  };
}
