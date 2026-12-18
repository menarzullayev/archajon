// Probes. Every check returns { id, ok, detail, info? }; deps (fetch/run/stat/readdir/now) are injectable for tests.
import { execFile } from 'node:child_process';
import { readdir, stat } from 'node:fs/promises';
import { promisify } from 'node:util';

const sh = promisify(execFile);
export const realDeps = {
  fetch: (...a) => fetch(...a),
  run: (file, args, o = {}) => sh(file, args, { timeout: 15_000, ...o }),
  stat,
  readdir,
  now: () => Date.now(),
};

// Never let a token or a DB password reach a log or a message.
export function scrub(text, secrets = []) {
  let t = String(text);
  for (const s of secrets) if (s) t = t.split(s).join('***');
  return t.replace(/bot\d+:[\w-]+/g, 'bot***').replace(/(postgres(?:ql)?:\/\/[^:\s/]+:)[^@\s]+@/g, '$1***@');
}

export function parseEnv(text) {
  const env = {};
  for (const line of text.split('\n')) {
    const m = /^\s*([A-Z0-9_]+)=(.*)$/.exec(line);
    if (m) env[m[1]] = m[2].trim().replace(/^(['"])(.*)\1$/, '$2');
  }
  return env;
}

const fail = (id, detail) => ({ id, ok: false, detail });
const pass = (id, info) => ({ id, ok: true, detail: 'ok', info });

async function guarded(id, fn) {
  try {
    return await fn();
  } catch (e) {
    return fail(id, `${e?.name === 'TimeoutError' ? 'timeout' : (e?.code ?? e?.message ?? e)}`.slice(0, 200));
  }
}

async function get(d, cfg, url) {
  const t0 = d.now();
  const res = await d.fetch(url, { signal: AbortSignal.timeout(cfg.timeoutMs), redirect: 'manual' });
  return { res, ms: d.now() - t0 };
}

export const publicHealth = (d, cfg) => guarded('public-health', async () => {
  const { res, ms } = await get(d, cfg, `${cfg.publicBase}/health`);
  if (res.status !== 200) return fail('public-health', `HTTP ${res.status}`);
  const body = await res.json().catch(() => null);
  if (body?.ok !== true) return fail('public-health', `body ok!=true (db=${body?.db ?? '?'})`);
  return pass('public-health', `${ms}ms`);
});

export const publicApp = (d, cfg) => guarded('public-app', async () => {
  const { res, ms } = await get(d, cfg, `${cfg.publicBase}/app/`);
  if (res.status !== 200) return fail('public-app', `HTTP ${res.status}`);
  if (!(await res.text()).includes('<html')) return fail('public-app', 'not HTML');
  return pass('public-app', `${ms}ms`);
});

export const localPort = (d, cfg, p) => guarded(p.id, async () => {
  const { res } = await get(d, cfg, p.url);
  return p.expect.includes(res.status) ? pass(p.id) : fail(p.id, `HTTP ${res.status}, expected ${p.expect.join('/')}`);
});

export const webhook = (d, cfg, env) => guarded('webhook', async () => {
  const res = await d.fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/getWebhookInfo`, { signal: AbortSignal.timeout(cfg.timeoutMs) });
  const j = await res.json();
  if (!j.ok) return fail('webhook', `getWebhookInfo: ${j.description ?? res.status}`);
  const w = j.result;
  if (!w.url) return fail('webhook', 'webhook URL is empty');
  if (w.pending_update_count > cfg.webhook.maxPending) return fail('webhook', `pending_update_count=${w.pending_update_count} > ${cfg.webhook.maxPending}`);
  const age = d.now() - (w.last_error_date ?? 0) * 1000;
  if (w.last_error_date && age < cfg.webhook.errorWindowMin * 60_000) {
    return fail('webhook', `last_error ${Math.round(age / 60_000)} daq oldin: ${w.last_error_message}`);
  }
  return pass('webhook', `pending=${w.pending_update_count}`);
});

export const supervisor = (d, cfg) => guarded('supervisor', async () => {
  // supervisorctl exits non-zero (3) when any program is not RUNNING, but still prints the table
  const out = await d.run(cfg.supervisorctl, ['-c', cfg.supervisorConf, 'status']).then((r) => r.stdout, (e) => e.stdout ?? Promise.reject(e));
  const state = Object.fromEntries(out.split('\n').map((l) => l.trim().split(/\s+/)).filter((x) => x[0]).map((x) => [x[0], x[1]]));
  const bad = cfg.programs.filter((p) => state[p] !== 'RUNNING').map((p) => `${p}=${state[p] ?? 'MISSING'}`);
  return bad.length ? fail('supervisor', bad.join(', ')) : pass('supervisor', `${cfg.programs.length} RUNNING`);
});

export const systemdUnits = (d, cfg) => guarded('systemd', async () => {
  const units = cfg.systemd?.units ?? [];
  // `systemctl is-active u1 u2 ...` prints one state per unit and exits non-zero if any is not active.
  const out = await d.run('systemctl', ['is-active', ...units]).then((r) => r.stdout, (e) => e.stdout ?? Promise.reject(e));
  const states = out.trim().split('\n').map((s) => s.trim());
  const bad = units.map((u, i) => [u, states[i] ?? 'unknown']).filter(([, s]) => s !== 'active').map(([u, s]) => `${u}=${s}`);
  return bad.length ? fail('systemd', bad.join(', ')) : pass('systemd', `${units.length} active`);
});

export const disk = (d, cfg) => guarded('disk', async () => {
  const { stdout } = await d.run('df', ['-Pk', cfg.diskPath]);
  const freeKb = Number(stdout.trim().split('\n').pop().trim().split(/\s+/)[3]);
  if (!Number.isFinite(freeKb)) return fail('disk', 'cannot parse df');
  const gb = freeKb / 1048576;
  return gb < cfg.minFreeGb ? fail('disk', `${gb.toFixed(1)} GB free < ${cfg.minFreeGb} GB`) : pass('disk', `${gb.toFixed(0)} GB free`);
});

export const backup = (d, cfg) => guarded('backup', async () => {
  const names = (await d.readdir(cfg.backupDir)).filter((n) => /^archajon-\d{8}-\d{4}\.dump$/.test(n));
  if (!names.length) return fail('backup', 'no dump found');
  const mt = await Promise.all(names.map(async (n) => (await d.stat(`${cfg.backupDir}/${n}`)).mtimeMs));
  const ageH = (d.now() - Math.max(...mt)) / 3_600_000;
  return ageH > cfg.backupMaxAgeH ? fail('backup', `newest dump ${ageH.toFixed(1)}h old > ${cfg.backupMaxAgeH}h`) : pass('backup', `newest ${ageH.toFixed(1)}h`);
});

const SQL = `select json_build_object('schedules', coalesce((select json_agg(json_build_object('name', name, 'status', last_status,
  'err', left(last_error, 120), 'late', extract(epoch from now() - next_run_at)))
  from jobs.schedules where enabled), '[]'::json))`;

// One psql call yields two checks: db connectivity and worker schedules.
export async function dbAndSchedules(d, cfg, env) {
  let out;
  try {
    const u = new URL(env.DATABASE_URL_JOBS);
    const penv = { ...process.env, PGHOST: u.hostname, PGPORT: u.port || '5432', PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: u.pathname.slice(1), PGCONNECT_TIMEOUT: '5' };
    out = (await d.run(cfg.psql, ['-X', '-At', '-v', 'ON_ERROR_STOP=1', '-c', SQL], { env: penv })).stdout;
  } catch (e) {
    return [fail('db', String(e?.stderr || e?.message || e).split('\n')[0].slice(0, 200))];
  }
  const list = JSON.parse(out).schedules;
  const failed = list.filter((s) => s.status === 'failed').map((s) => `${s.name}${s.err ? ` (${s.err})` : ''}`);
  const stale = list.filter((s) => s.late > cfg.schedules.staleMin * 60).map((s) => `${s.name} ${Math.round(s.late / 60)} daq kechikdi`);
  const problems = [...failed.map((f) => `failed: ${f}`), ...stale.map((s) => `stale: ${s}`)];
  return [pass('db', 'connected'), problems.length ? fail('schedules', problems.join('; ').slice(0, 400)) : pass('schedules', `${list.length} jobs ok`)];
}

export async function runAll(d, cfg, env, { demoFail = false } = {}) {
  // The service-manager check differs per host: supervisor on hsm, systemd on Oracle.
  const service = cfg.serviceManager === 'systemd' ? systemdUnits(d, cfg) : supervisor(d, cfg);
  const jobs = [
    publicHealth(d, cfg), publicApp(d, cfg), webhook(d, cfg, env), service, disk(d, cfg), backup(d, cfg),
    ...cfg.ports.map((p) => localPort(d, cfg, p)),
    dbAndSchedules(d, cfg, env),
  ];
  // demo: a check aimed at a closed local port, to exercise the alert path without touching real services
  if (demoFail) jobs.push(localPort(d, cfg, { id: 'demo-closed-port', url: 'http://127.0.0.1:1/health', expect: [200] }));
  const all = (await Promise.all(jobs)).flat();
  return all.filter((r) => !cfg.disabled.includes(r.id));
}

export async function sendTelegram(d, cfg, env, text) {
  const res = await d.fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: env.OWNER_CHAT_ID, text, disable_web_page_preview: true }),
    signal: AbortSignal.timeout(cfg.timeoutMs),
  });
  if (!res.ok) throw new Error(`sendMessage HTTP ${res.status}`);
}
