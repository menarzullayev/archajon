import { reportIncident, splitForIncident, type IncidentSql } from '@archajon/shared/incidents';
import type { Sql } from './types.ts';

/**
 * Tells the owner about something that needs attention. It becomes an info incident (decision 2/16): one message per fingerprint
 * every 6 hours, sent by the bot's dispatcher in Uzbek. `code` picks the main line; `details` holds only counts, names and ids.
 */
export async function alertOwners(sql: Sql, code: string, details: Record<string, unknown>, dedupe: string): Promise<void> {
  const d = details as { text?: unknown; action?: unknown; actor?: unknown; limit?: unknown };
  if (code === 'error_digest') {
    const { title, detail } = splitForIncident(String(d.text ?? ''));
    await reportIncident(sql as unknown as IncidentSql, { fingerprint: dedupe, severity: 'info', service: 'api', title, detail });
    return;
  }
  if (code === 'limit_hit') {
    await reportIncident(sql as unknown as IncidentSql, {
      fingerprint: dedupe, severity: 'info', service: 'api', title: `Admin amali chegaraga yetdi: ${String(d.action ?? '')}`,
      detail: `actor ${String(d.actor ?? '')} · limit ${String(d.limit ?? '')}`,
    });
    return;
  }
  await reportIncident(sql as unknown as IncidentSql, { fingerprint: dedupe, severity: 'info', service: 'api', title: `Admin ogohlantirish: ${code.slice(0, 80)}`, detail: '' });
}
