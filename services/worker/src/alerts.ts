import { reportIncident, resolveIncident, type IncidentSeverity, type IncidentSql } from '@archajon/shared/incidents';

/** What an owner alert needs: the incident store (the bot's dispatcher sends it) and the owner's chat. */
export interface AlertCtx { sql?: IncidentSql | undefined; ownerChatId?: number | undefined; botToken?: string | undefined; fetch?: typeof fetch | undefined }

export interface AlertOpts { severity?: IncidentSeverity; service?: string; detail?: string }

/**
 * Tells the owner something is wrong. The alert becomes an incident (one row per fingerprint): repeats update the row, the owner gets
 * one message when it opens, at most one repeat an hour while it stays open, and one "tuzaldi" when it is resolved (see resolveOwnerAlert).
 * `title` is the plain Uzbek main line; `detail` holds the technical facts (names, codes, counts), never personal data.
 * Without the owner's chat or the incident store the alert cannot be recorded: it throws, so the failure stays loud in jobs.schedules.last_error.
 */
export async function alertOwner(c: AlertCtx, fingerprint: string, title: string, opts: AlertOpts = {}): Promise<void> {
  if (!c.ownerChatId) throw new Error('OWNER_CHAT_ID not configured: the alert was NOT recorded: ' + title.slice(0, 120));
  if (!c.sql) throw new Error('incident store not available: the alert was NOT recorded: ' + title.slice(0, 120));
  await reportIncident(c.sql, { fingerprint, severity: opts.severity ?? 'degraded', service: opts.service ?? 'worker', title: title.slice(0, 300), detail: opts.detail ?? '' });
}

/** The problem behind this fingerprint is gone: sends "tuzaldi" if the owner was told about it. */
export async function resolveOwnerAlert(c: AlertCtx, fingerprint: string): Promise<boolean> {
  return c.sql ? resolveIncident(c.sql, fingerprint) : false;
}
