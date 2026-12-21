import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { backup, dbAndSchedules, disk, localPort, parseEnv, publicApp, publicHealth, runAll, scrub, supervisor, systemdUnits, webhook } from '../checks.mjs';
import { loadConfig, round } from '../monitor.mjs';

const NOW = 1_800_000_000_000;
const cfg = await loadConfig('/nonexistent.json');
const env = { BOT_TOKEN: '123456:SECRET-token', OWNER_CHAT_ID: '42', DATABASE_URL_JOBS: 'postgres://jobs:p%40ss@127.0.0.1:5993/archajon' };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

// routes by URL substring -> Response | Error | function
function fakeDeps(routes = {}, over = {}) {
  const sent = [];
  return {
    sent,
    now: () => NOW,
    fetch: async (url, init) => {
      if (url.includes('/sendMessage')) { sent.push(JSON.parse(init.body)); return json({ ok: true }); }
      const key = Object.keys(routes).find((k) => url.includes(k));
      const r = routes[key];
      if (r instanceof Error) throw r;
      return typeof r === 'function' ? r() : r.clone();
    },
    run: async () => ({ stdout: '' }),
    stat: async () => ({ mtimeMs: NOW - 3_600_000 }),
    readdir: async () => ['archajon-20261215-0600.dump', 'pre-0027-x.dump', 'archajon-manual-1.dump'],
    ...over,
  };
}

describe('probes', () => {
  it('public health: ok, bad status, db down body, timeout', async () => {
    expect((await publicHealth(fakeDeps({ '/health': json({ ok: true, db: 'up' }) }), cfg)).ok).toBe(true);
    expect((await publicHealth(fakeDeps({ '/health': json({}, 502) }), cfg)).detail).toBe('HTTP 502');
    expect((await publicHealth(fakeDeps({ '/health': json({ ok: false, db: 'down' }) }), cfg)).detail).toContain('db=down');
    const t = Object.assign(new Error('x'), { name: 'TimeoutError' });
    expect((await publicHealth(fakeDeps({ '/health': t }), cfg)).detail).toBe('timeout');
  });

  it('public app must serve HTML', async () => {
    expect((await publicApp(fakeDeps({ '/app/': new Response('<!doctype html><html>') }), cfg)).ok).toBe(true);
    expect((await publicApp(fakeDeps({ '/app/': new Response('nope') }), cfg)).ok).toBe(false);
  });

  it('local port honours the expected status list (ledger 401 is healthy)', async () => {
    const p = { id: 'port-ledger', url: 'http://127.0.0.1:8031/health', expect: [200, 401] };
    expect((await localPort(fakeDeps({ 8031: json({}, 401) }), cfg, p)).ok).toBe(true);
    expect((await localPort(fakeDeps({ 8031: json({}, 500) }), cfg, p)).ok).toBe(false);
    expect((await localPort(fakeDeps({ 8031: Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }) }), cfg, p)).detail).toBe('ECONNREFUSED');
  });

  it('webhook: pending, recent error, old error ignored, empty url', async () => {
    const hook = (r) => fakeDeps({ getWebhookInfo: json({ ok: true, result: r }) });
    const base = { url: 'https://x/tg', pending_update_count: 0 };
    expect((await webhook(hook(base), cfg, env)).ok).toBe(true);
    expect((await webhook(hook({ ...base, pending_update_count: 500 }), cfg, env)).detail).toContain('pending_update_count=500');
    const recent = { ...base, last_error_date: NOW / 1000 - 300, last_error_message: 'Wrong response' };
    expect((await webhook(hook(recent), cfg, env)).detail).toContain('Wrong response');
    expect((await webhook(hook({ ...base, last_error_date: NOW / 1000 - 7200, last_error_message: 'old' }), cfg, env)).ok).toBe(true);
    expect((await webhook(hook({ url: '', pending_update_count: 0 }), cfg, env)).detail).toContain('empty');
  });

  it('supervisor: parses status, reads stdout even on non-zero exit', async () => {
    const table = cfg.programs.map((p) => `${p.padEnd(24)}RUNNING   pid 1, uptime 0:01:00`).join('\n');
    expect((await supervisor(fakeDeps({}, { run: async () => ({ stdout: table }) }), cfg)).ok).toBe(true);
    const broken = table.split('\n').filter((l) => !l.startsWith('archajon-redis')).map((l) => (l.startsWith('archajon-bot ') ? 'archajon-bot FATAL' : l)).join('\n');
    const r = await supervisor(fakeDeps({}, { run: async () => { throw Object.assign(new Error('exit 3'), { stdout: broken }); } }), cfg);
    expect(r.detail).toContain('archajon-bot=FATAL');
    expect(r.detail).toContain('archajon-redis=MISSING');
  });

  it('systemd: all active ok; a non-active unit fails; stdout is read even on non-zero exit', async () => {
    const scfg = { ...cfg, systemd: { units: ['archajon-api', 'archajon-bot', 'archajon-worker'] } };
    const ok = await systemdUnits(fakeDeps({}, { run: async () => ({ stdout: 'active\nactive\nactive\n' }) }), scfg);
    expect(ok.ok).toBe(true);
    expect(ok.info).toBe('3 active');
    const r = await systemdUnits(fakeDeps({}, { run: async () => { throw Object.assign(new Error('exit 3'), { stdout: 'active\nfailed\nactivating\n' }); } }), scfg);
    expect(r.ok).toBe(false);
    expect(r.detail).toContain('archajon-bot=failed');
    expect(r.detail).toContain('archajon-worker=activating');
  });

  it('runAll uses the systemd check (not supervisor) when serviceManager is systemd', async () => {
    const scfg = { ...cfg, serviceManager: 'systemd', systemd: { units: ['archajon-api'] } };
    const deps = fakeDeps({}, { run: async (file) => ({ stdout: file === 'df' ? 'h\nx 1 1 999999999 1% /' : file === 'systemctl' ? 'active\n' : file.endsWith('psql') ? '{"schedules":[]}' : '' }) });
    const ids = (await runAll(deps, scfg, env)).map((r) => r.id);
    expect(ids).toContain('systemd');
    expect(ids).not.toContain('supervisor');
  });

  it('disk: absolute free GB threshold', async () => {
    const df = (kb) => ({ run: async () => ({ stdout: `Filesystem 1024-blocks Used Available Capacity Mounted\n/dev/sdb1 1 1 ${kb} 95% /home` }) });
    expect((await disk(fakeDeps({}, df(300 * 1048576)), cfg)).ok).toBe(true);
    expect((await disk(fakeDeps({}, df(5 * 1048576)), cfg)).detail).toContain('5.0 GB free');
  });

  it('backup: newest regular dump only; stale and missing fail', async () => {
    expect((await backup(fakeDeps(), cfg)).ok).toBe(true);
    const old = { stat: async () => ({ mtimeMs: NOW - 40 * 3_600_000 }) };
    expect((await backup(fakeDeps({}, old), cfg)).detail).toContain('40.0h');
    expect((await backup(fakeDeps({}, { readdir: async () => ['pre-0027-x.dump'] }), cfg)).detail).toBe('no dump found');
  });

  it('db + schedules: all good, failed job, stale job, db down', async () => {
    const run = (rows) => ({ run: async (_f, _a, o) => { expect(o.env.PGPASSWORD).toBe('p@ss'); return { stdout: JSON.stringify({ schedules: rows }) }; } });
    const ok = await dbAndSchedules(fakeDeps({}, run([{ name: 'a', status: 'ok', late: 5 }])), cfg, env);
    expect(ok.map((r) => [r.id, r.ok])).toEqual([['db', true], ['schedule:a', true], ['schedule-late:a', true]]);
    const bad = await dbAndSchedules(fakeDeps({}, run([{ name: 'a', status: 'failed', err: 'oops', late: 5 }, { name: 'b', status: 'ok', late: 3600 }])), cfg, env);
    expect(bad.find((r) => r.id === 'schedule:a')).toMatchObject({ ok: false, detail: 'oops' });
    expect(bad.find((r) => r.id === 'schedule-late:b')).toMatchObject({ ok: false, detail: '60 daq kechikdi' });
    expect(bad.find((r) => r.id === 'schedule:b').ok).toBe(true);
    const down = await dbAndSchedules(fakeDeps({}, { run: async () => { throw Object.assign(new Error('x'), { stderr: 'psql: connection refused\nmore' }); } }), cfg, env);
    expect(down).toHaveLength(1);
    expect(down[0]).toMatchObject({ id: 'db', ok: false, detail: 'psql: connection refused' });
  });
});

describe('helpers', () => {
  it('scrub removes tokens and DB passwords', () => {
    const t = scrub('GET https://api.telegram.org/bot123456:SECRET-token/x postgres://u:pw@h/d 123456:SECRET-token', [env.BOT_TOKEN]);
    expect(t).not.toMatch(/SECRET|pw@/);
  });
  it('parseEnv handles quotes and comments', () => {
    expect(parseEnv('# c\nA=1\nB="two"\n')).toEqual({ A: '1', B: 'two' });
  });
});

describe('round (end to end with fakes)', () => {
  const happy = {
    '127.0.0.1:1/': Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }),
    '/health': json({ ok: true, db: 'up' }), '/app/': new Response('<html>'), getWebhookInfo: json({ ok: true, result: { url: 'u', pending_update_count: 0 } }),
    8030: json({}), 8031: json({}, 401), 8032: json({}), 8033: json({}),
  };
  const mk = async (over = {}) => {
    const dir = await mkdtemp(join(tmpdir(), 'mon-'));
    const envFile = join(dir, 'w.env');
    await import('node:fs/promises').then((f) => f.writeFile(envFile, `BOT_TOKEN=${env.BOT_TOKEN}\nOWNER_CHAT_ID=42\nDATABASE_URL_JOBS=${env.DATABASE_URL_JOBS}\n`));
    const table = cfg.programs.map((p) => `${p} RUNNING pid 1`).join('\n');
    const run = async (file) => ({ stdout: file === 'df' ? 'h\nx 1 1 999999999 1% /' : file.endsWith('psql') ? '{"schedules":[]}' : table });
    const writes = [];
    const recording = async (file, args, o) => { const stmt = String(args?.at(-1) ?? ''); if (stmt.includes('ops.incident_')) writes.push(stmt); return run(file, args, o); };
    const deps = fakeDeps(happy, { run: recording, ...over });
    const inner = recording;
    deps.run = async (file, args, o) => { const stmt = String(args?.at(-1) ?? ''); if (stmt.includes('ops.incident_report')) { writes.push(stmt); return { stdout: '42\n' }; } return inner(file, args, o); };
    return { c: { ...cfg, envFile, stateFile: join(dir, 'state.json'), alert: { ...cfg.alert, heartbeatHourUtc: 25 } }, deps, writes };
  };

  it('all green: no message sent', async () => {
    const { c, deps } = await mk();
    const res = await round({ cfg: c, deps, log: () => {} });
    expect(res.filter((r) => !r.ok)).toEqual([]);
    expect(deps.sent).toEqual([]);
  });

  it('demo-fail records one incident for the failing check; the token never appears in what is written or logged', async () => {
    const { c, deps, writes } = await mk();
    c.alert.failAfter = 1;
    const lines = [];
    await round({ cfg: c, deps, demoFail: true, log: (l) => lines.push(l) });
    await round({ cfg: c, deps, demoFail: true, log: (l) => lines.push(l) });
    const reports = writes.filter((w) => w.includes('ops.incident_report') && w.includes('demo-closed-port'));
    expect(reports).toHaveLength(1);   // the second round is inside the 10-minute refresh: nothing new is written
    expect(reports[0]).toContain("'check:demo-closed-port'");
    expect(JSON.stringify([writes, lines])).not.toContain('SECRET');
    expect(JSON.parse(await readFile(c.stateFile, 'utf8')).outbox).toEqual([]);
    expect(deps.sent).toEqual([]);   // nothing goes to Telegram from the monitor any more
  });

  it('a write that fails stays in the outbox and is retried next round', async () => {
    const { c, deps, writes } = await mk();
    c.alert.failAfter = 1;
    const orig = deps.run;
    let down = true;
    deps.run = async (file, args, o) => { if (down && String(args?.at(-1)).includes('ops.incident_')) throw new Error('connection refused'); return orig(file, args, o); };
    await round({ cfg: c, deps, demoFail: true, log: () => {} });
    expect(JSON.parse(await readFile(c.stateFile, 'utf8')).outbox).toHaveLength(1);
    down = false;
    await round({ cfg: c, deps, demoFail: true, log: () => {} });
    expect(writes.filter((w) => w.includes('demo-closed-port'))).toHaveLength(1);
  });

  it('dry-run prints the writes, writes nothing, keeps no state', async () => {
    const { c, deps, writes } = await mk();
    c.alert.failAfter = 1;
    const lines = [];
    await round({ cfg: c, deps, dryRun: true, demoFail: true, log: (l) => lines.push(l) });
    expect(writes).toEqual([]);
    expect(lines.join('\n')).toContain('[dry-run] would write');
    await expect(readFile(c.stateFile)).rejects.toThrow();
  });

  it('bot down: the monitor sends the owner alert itself and marks it sent, so the bot dispatcher does not repeat it', async () => {
    const { c, deps, writes } = await mk();
    c.alert.failAfter = 1;
    const f0 = deps.fetch;
    deps.fetch = async (u, i) => (u.includes('8032') ? new Response('', { status: 500 }) : f0(u, i));
    await round({ cfg: c, deps, log: () => {} });
    expect(deps.sent).toHaveLength(1);
    expect(deps.sent[0].text).toContain('bot ishlamayapti');
    expect(writes.some((w) => w.includes('ops.incident_report') && w.includes("'check:port-bot'"))).toBe(true);
    expect(writes.some((w) => w.includes('ops.incident_sent(42'))).toBe(true);
  });

  it('disabled checks are skipped', async () => {
    const { c, deps } = await mk();
    c.disabled = ['backup', 'port-worker'];
    const ids = (await runAll(deps, c, env)).map((r) => r.id);
    expect(ids).not.toContain('backup');
    expect(ids).not.toContain('port-worker');
  });
});
