// Pure detection: (state, check results, clock) -> (new state, incident commands). No I/O.
// A command is { op: 'report', fingerprint, severity, service, title, detail } or { op: 'resolve', fingerprint }; monitor.mjs writes them
// to ops.incidents (migration 0079), and the bot's dispatcher sends the owner one message per incident (decision 2/16 of 2026-12-21).
const MIN = 60_000;
/** while a check keeps failing the incident is refreshed this often (the owner's messages are governed by the incident itself: once an hour) */
const REPORT_EVERY_MIN = 10;

export const emptyState = () => ({ checks: {}, outbox: [], hbDay: null, muteUntil: 0 });

const LABEL = {
  db: 'Ma\'lumotlar bazasi', 'public-health': 'Ommaviy /health', 'public-app': 'Mini App sayti', webhook: 'Telegram webhook',
  supervisor: 'servislar (supervisor)', systemd: 'servislar', disk: 'disk joyi', backup: 'zaxira nusxa',
  'port-api': 'API', 'port-ledger': 'ledger', 'port-bot': 'bot', 'port-worker': 'worker',
};
const DEGRADED = new Set(['disk', 'backup']);
/** when these are down the bot may be down too: the monitor sends that alert itself (direct), it cannot wait for the bot */
const DIRECT = new Set(['port-bot', 'systemd', 'supervisor']);
const isSchedule = (id) => id.startsWith('schedule:') || id.startsWith('schedule-late:');
const scheduleName = (id) => id.replace(/^schedule(-late)?:/, '');

/** critical: the owner's money, the public site, the bot or the API is affected; degraded: the service works but needs attention */
export function severityOf(id) {
  if (isSchedule(id)) return scheduleName(id).startsWith('ledger.') ? 'critical' : 'degraded';
  return DEGRADED.has(id) ? 'degraded' : 'critical';
}
const labelOf = (id) => (isSchedule(id) ? `Rejali ish: ${scheduleName(id)}` : LABEL[id] ?? id);

function report(r) {
  const sev = severityOf(r.id);
  const title = isSchedule(r.id)
    ? `Rejali ish bajarilmadi: ${scheduleName(r.id)}`
    : `${labelOf(r.id)} ishlamayapti`;
  return { op: 'report', fingerprint: r.id.startsWith('schedule') ? r.id : `check:${r.id}`, severity: sev, service: 'monitor', title, detail: `${r.id} · ${r.detail}`.slice(0, 900), direct: DIRECT.has(r.id) };
}

/** The daily line: the status first (green / yellow / red), what is broken right after it, then the counts. */
export function dailyStatus(results) {
  const bad = results.filter((r) => !r.ok);
  const names = (xs) => { const n = xs.map((r) => labelOf(r.id)); return n.length > 4 ? `${n.slice(0, 4).join(', ')} va yana ${n.length - 4}` : n.join(', '); };
  const crit = bad.filter((r) => severityOf(r.id) === 'critical');
  const deg = bad.filter((r) => severityOf(r.id) === 'degraded');
  const head = crit.length ? `🔴 Archajon — jiddiy: ${names(crit)}` : deg.length ? `🟡 Archajon — pasaygan: ${names(deg)}` : '💚 Archajon — hammasi yaxshi';
  const info = results.filter((r) => r.info && r.ok).map((r) => `${r.id}: ${r.info}`);
  return [head, `Tekshiruv: ${results.length - bad.length}/${results.length} yaxshi`, ...bad.map((r) => `${r.id}: ${r.detail}`.slice(0, 200)), ...info].join('\n');
}

export function decide(prev, results, now, cfg) {
  const a = cfg.alert;
  const s = structuredClone(prev ?? emptyState());
  const cmds = [];

  for (const r of results) {
    const c = (s.checks[r.id] ??= { bad: 0, good: 0, alerted: false, lastNote: 0 });
    if (r.ok) { c.good++; c.bad = 0; } else { c.bad++; c.good = 0; }

    if (!r.ok && c.bad >= a.failAfter && (!c.alerted || now - c.lastNote >= REPORT_EVERY_MIN * MIN)) {
      c.alerted = true;
      c.lastNote = now;
      cmds.push(report(r));
    } else if (r.ok && c.alerted && c.good >= a.recoverAfter) {
      c.alerted = false;
      c.lastNote = 0;
      cmds.push({ op: 'resolve', fingerprint: r.id.startsWith('schedule') ? r.id : `check:${r.id}` });
    }
  }

  const day = new Date(now).toISOString().slice(0, 10);
  if (new Date(now).getUTCHours() >= a.heartbeatHourUtc && s.hbDay !== day) {
    s.hbDay = day;
    const [title, ...lines] = dailyStatus(results).split('\n');
    cmds.push({ op: 'report', fingerprint: `daily:${day}`, severity: 'info', service: 'monitor', title, detail: lines.join(' · ').slice(0, 900) });
  }

  // muted: state keeps advancing, but nothing is written
  if (now >= s.muteUntil) for (const cmd of cmds) s.outbox.push({ ...cmd, at: now });
  return { state: s, queued: now >= s.muteUntil ? cmds : [] };
}
