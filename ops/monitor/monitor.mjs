#!/usr/bin/env node
// Archajon external monitor. Usage:
//   node monitor.mjs --loop                 run forever (supervisor mode), one round per intervalSec
//   node monitor.mjs --once [--dry-run]     one round; --dry-run prints messages instead of sending
//   node monitor.mjs --demo-fail --state F  add a check on a closed port with failAfter=1 (alert-path test; use a scratch --state)
//   node monitor.mjs mute <minutes> | unmute
//   --config <file> overrides defaults (deep merge); default ~/apps/archajon/monitor/config.json if present
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { realDeps, runAll, parseEnv, scrub, applyIncident, markSent, sendTelegram } from './checks.mjs';
import { decide, emptyState } from './decide.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const home = (p) => p.replace(/^~(?=\/)/, homedir());
const merge = (a, b) => Object.fromEntries(Object.keys({ ...a, ...b }).map((k) => [k, b?.[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) ? merge(a[k] ?? {}, b[k]) : (b?.[k] ?? a[k])]));
const readJson = async (f, dflt) => readFile(f, 'utf8').then(JSON.parse, (e) => (e.code === 'ENOENT' && dflt !== undefined ? dflt : Promise.reject(e)));

export async function loadConfig(file) {
  const cfg = merge(await readJson(resolve(here, 'config.default.json')), await readJson(home(file ?? '~/apps/archajon/monitor/config.json'), {}));
  for (const k of ['envFile', 'stateFile', 'psql', 'supervisorConf', 'diskPath', 'backupDir']) cfg[k] = home(cfg[k]);
  return cfg;
}

async function saveState(file, s) {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(`${file}.tmp`, JSON.stringify(s));
  await rename(`${file}.tmp`, file);
}

// One round: probe, decide, record incidents. Commands that could not be written stay in the outbox and are retried (dropped after 1 h).
export async function round({ cfg, deps = realDeps, dryRun = false, demoFail = false, log = console.log }) {
  const env = parseEnv(await readFile(cfg.envFile, 'utf8'));
  const secrets = [env.BOT_TOKEN, env.DATABASE_URL_JOBS].filter(Boolean);
  const results = await runAll(deps, cfg, env, { demoFail });
  const state = await readJson(cfg.stateFile, emptyState());
  const { state: next } = decide(state, results, deps.now(), cfg);
  const keep = [];
  for (const m of next.outbox) {
    if (deps.now() - m.at > 3_600_000) continue;
    const c = { ...m, title: scrub(m.title, secrets), detail: scrub(m.detail, secrets) };
    try {
      if (dryRun) log(`[dry-run] would write: ${JSON.stringify(c)}`);
      else if (c.direct && c.op === 'report') {
        // the bot may be down: record the incident, send it from here, then mark it sent
        const id = await applyIncident(deps, cfg, env, c);
        const icon = c.severity === 'critical' ? '🔴 ' : c.severity === 'degraded' ? '🟡 ' : '';
        const msgId = await sendTelegram(deps, cfg, env, scrub(`${icon}${c.title}\n${c.detail}`, secrets));
        await markSent(deps, cfg, env, id, msgId);
      } else await applyIncident(deps, cfg, env, c);
    } catch (e) {
      log(`incident write failed, will retry: ${scrub(e.message, secrets)}`);
      keep.push(m);
    }
  }
  next.outbox = keep;
  if (!dryRun) await saveState(cfg.stateFile, next);
  log(results.map((r) => `${r.ok ? 'OK  ' : 'FAIL'} ${r.id}${r.ok ? (r.info ? ` (${r.info})` : '') : ` — ${scrub(r.detail, secrets)}`}`).join('\n'));
  return results;
}

async function main(argv) {
  const opt = (n) => argv[argv.indexOf(n) + 1];
  const cfg = await loadConfig(argv.includes('--config') ? opt('--config') : undefined);
  if (argv.includes('--state')) cfg.stateFile = resolve(opt('--state'));
  if (argv.includes('--demo-fail')) cfg.alert.failAfter = 1;
  if (argv[0] === 'mute' || argv[0] === 'unmute') {
    const s = await readJson(cfg.stateFile, emptyState());
    s.muteUntil = argv[0] === 'mute' ? Date.now() + Number(argv[1]) * 60_000 : 0;
    await saveState(cfg.stateFile, s);
    return console.log(argv[0] === 'mute' ? `muted until ${new Date(s.muteUntil).toISOString()}` : 'unmuted');
  }
  const o = { cfg, dryRun: argv.includes('--dry-run'), demoFail: argv.includes('--demo-fail') };
  if (!argv.includes('--loop')) return void (await round(o));
  for (;;) {
    const t0 = Date.now();
    await round(o).catch((e) => console.error(`round crashed: ${e.message}`));
    await new Promise((r) => setTimeout(r, Math.max(1000, cfg.intervalSec * 1000 - (Date.now() - t0))));
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
