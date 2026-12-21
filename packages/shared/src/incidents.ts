/**
 * Owner alert incident center (decisions 2/16, 5/16, 6/16, 7/16 of 2026-12-21). Every owner alert of every service goes through
 * `reportIncident` / `resolveIncident` (SQL functions ops.incident_report / ops.incident_resolve, migration 0079). Only the bot's
 * dispatcher sends them to Telegram, using `renderIncident` for the text. Owner text is Uzbek: the plain line first, the technical
 * detail (SQLSTATE, endpoint, ids) below it.
 *
 * Not exported from the package barrel: it is for services, not for the Mini App bundle (like error-digest).
 */

export type IncidentSeverity = 'critical' | 'degraded' | 'info';

/** The one query shape the helpers need; a postgres.js `sql` satisfies it. */
export type IncidentSql = (strings: TemplateStringsArray, ...values: any[]) => PromiseLike<any>;

export interface IncidentInput {
  /** one problem = one fingerprint, stable across runs: no PIDs, times, SQL fragments or ids in it */
  fingerprint: string;
  severity: IncidentSeverity;
  /** where it comes from: "schedule", "api", "bot", "ledger", "payment", "ai_job", "fraud", "monitor", "digest" */
  service: string;
  /** the plain Uzbek main line (may start with the owner's emoji for info) */
  title: string;
  /** technical detail, shown under the main line: codes, endpoints, ids, never personal data */
  detail?: string;
}

/** What the dispatcher reads from ops.incident_due. */
export interface DueIncident {
  id: number | string | bigint;
  kind: 'open' | 'recovered';
  severity: IncidentSeverity;
  service: string;
  title: string;
  detail: string;
  event_count: number;
  first_seen_at: Date | string;
  resolved_at: Date | string | null;
}

export async function reportIncident(sql: IncidentSql, i: IncidentInput): Promise<string> {
  const rows = await sql`select ops.incident_report(${i.fingerprint}, ${i.severity}, ${i.service}, ${i.title}, ${i.detail ?? ''}) as id`;
  return String(rows[0]?.['id'] ?? '');
}

export async function resolveIncident(sql: IncidentSql, fingerprint: string): Promise<boolean> {
  const rows = await sql`select ops.incident_resolve(${fingerprint}) as ok`;
  return rows[0]?.['ok'] === true;
}

/** Schedule names as the owner reads them (the rest keep their technical name). */
export const SCHEDULE_LABELS: Readonly<Record<string, string>> = {
  'core.close_marathons': 'marafonlarni yopish',
  'ledger.scan_fraud': 'firibgarlik tekshiruvi',
  'ledger.run_reconciliation': 'pul tekshiruvi',
  'ledger.reconcile_telegram': 'Stars tekshiruvi',
  'ledger.pay_rewards': "mukofotlarni to'lash",
  'core.broadcast_tick': 'ommaviy xabarlar',
};

/** "dd.mm HH:MM" in Tashkent time (UTC+5, no DST) */
export function tashkentStamp(at: Date | string | number): string {
  const d = new Date(new Date(at).getTime() + 5 * 3600_000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

/** "45 daq", "2 soat 5 daq", "3 kun" */
export function uzDuration(fromMs: number, toMs: number): string {
  const m = Math.max(0, Math.round((toMs - fromMs) / 60_000));
  if (m < 60) return `${m} daq`;
  const h = Math.floor(m / 60);
  if (h < 48) return m % 60 ? `${h} soat ${m % 60} daq` : `${h} soat`;
  return `${Math.floor(h / 24)} kun`;
}

const ICON: Record<IncidentSeverity, string> = { critical: '🔴 ', degraded: '🟡 ', info: '' };

/** The text the owner gets. Main line first; technical detail below; never a raw English sentence of our own. */
export function renderIncident(d: DueIncident, now: number = Date.now()): string {
  if (d.kind === 'recovered') {
    const from = new Date(d.first_seen_at).getTime();
    const to = d.resolved_at ? new Date(d.resolved_at).getTime() : now;
    return `✅ Tuzaldi: ${d.title}\nUzilish davomiyligi: ${uzDuration(from, to)}`;
  }
  const head = `${ICON[d.severity]}${d.title}`;
  const meta = d.event_count > 1
    ? `Takrorlandi: ${d.event_count} marta · boshlandi: ${tashkentStamp(d.first_seen_at)}`
    : `Boshlandi: ${tashkentStamp(d.first_seen_at)}`;
  const tech = d.detail ? `\n\nTexnik: ${d.detail}` : '';
  return `${head}\n${meta}${tech}`.slice(0, 3900);
}

/** A multi-line owner text (digests, summaries) as an incident: the first line is the main line, the rest is the technical detail. */
export function splitForIncident(text: string): { title: string; detail: string } {
  const [first = '', ...rest] = text.split('\n');
  return { title: first.trim().slice(0, 300) || 'Archajon', detail: rest.join('\n').trim().slice(0, 1000) };
}
