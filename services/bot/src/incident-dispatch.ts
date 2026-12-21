import { renderIncident, type DueIncident, type IncidentSql } from '@archajon/shared/incidents';
import type { Button } from './ports.js';

/**
 * The one sender of owner alerts (decision 2/16 of 2026-12-21): takes what ops.incident_due says is due, sends it to the owner's chat,
 * and records the message id (ops.incident_sent). A failed send stays due and is retried on the next pass; ops.incident_send_failed
 * stops it after 10 tries (the row stays visible in the admin panel).
 */
export interface IncidentDispatchOpts {
  sql: IncidentSql;
  ownerChatId: number;
  send: (chatId: number, text: string, buttons?: Button[][]) => Promise<number>;
  /** the admin panel's base address (ADMIN_PANEL_URL): an open incident gets "🛠 Admin panelda ochish" linking to its page */
  adminUrl?: string | undefined;
  log?: (m: string) => void;
  now?: () => number;
}

export async function dispatchIncidents(o: IncidentDispatchOpts): Promise<number> {
  const due = (await o.sql`select * from ops.incident_due(20)`) as DueIncident[];
  let sent = 0;
  for (const i of due) {
    const text = renderIncident(i, o.now?.() ?? Date.now());
    const buttons: Button[][] | undefined = o.adminUrl && i.kind === 'open'
      ? [[{ text: '🛠 Admin panelda ochish', url: `${o.adminUrl.replace(/\/+$/, '')}/#/incidents/${String(i.id)}` }]]
      : undefined;
    try {
      const messageId = await o.send(o.ownerChatId, text, buttons);
      await o.sql`select ops.incident_sent(${String(i.id)}, ${i.kind}, ${messageId})`;
      sent++;
    } catch (e) {
      await Promise.resolve(o.sql`select ops.incident_send_failed(${String(i.id)})`).catch(() => undefined);
      o.log?.(`incident ${String(i.id)} not sent (${e instanceof Error ? e.name : 'error'})`);
    }
  }
  return sent;
}
