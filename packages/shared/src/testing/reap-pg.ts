import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Reap leaked embedded-postgres test datadirs left by a previous run that was
 * killed/cancelled before its teardown ran. On Windows CI this orphans a
 * postgres.exe cluster plus an `archajon-*pg-*` temp dir, which piled up and
 * filled C: (2026-12-21: 400k+ files). Called at the start of every test
 * global-setup so each run self-heals. Best-effort: never throws, and only
 * touches dirs older than maxAgeMs so a concurrent run's live cluster is safe.
 */
export function reapStaleTestPg(maxAgeMs = 60 * 60 * 1000, base = tmpdir()): void {
  let entries: string[];
  try {
    entries = readdirSync(base);
  } catch {
    return;
  }
  const now = Date.now();
  for (const name of entries) {
    if (!/^archajon-.*pg-/.test(name)) continue;
    const dir = join(base, name);
    try {
      if (now - statSync(dir).mtimeMs < maxAgeMs) continue; // fresh → may belong to a concurrent run
      const pidFile = join(dir, 'postmaster.pid');
      if (existsSync(pidFile)) {
        const pid = Number.parseInt(readFileSync(pidFile, 'utf8').split('\n', 1)[0] ?? '', 10);
        if (Number.isInteger(pid) && pid > 0) killPostgres(pid);
      }
      rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 300 });
    } catch {
      // best-effort: skip a dir that is locked or racing another reaper
    }
  }
}

/** Stop a leaked postgres process by PID, but only if that PID really is postgres.exe (avoid PID reuse). */
function killPostgres(pid: number): void {
  try {
    if (process.platform === 'win32') {
      const out = execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/FI', 'IMAGENAME eq postgres.exe', '/NH'], { encoding: 'utf8' });
      if (/postgres\.exe/i.test(out)) execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      process.kill(pid, 0); // throws if the PID is not alive
      process.kill(pid, 'SIGKILL');
    }
  } catch {
    // already gone, or not ours
  }
}
