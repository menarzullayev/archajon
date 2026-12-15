import type { Sql } from './types.ts';

/** Tells every owner about something that needs attention (transactional: quiet hours and the daily cap do not apply). */
export async function alertOwners(sql: Sql, code: string, details: Record<string, unknown>, dedupe: string): Promise<void> {
  const owners = await sql<{ user_id: number }[]>`select user_id from core.admin_users where role = 'owner'`;
  for (const o of owners) await sql`select core.enqueue_notification(${o.user_id}, 'admin_alert', ${sql.json({ code, ...details } as never)}, ${dedupe}, true)`;
}
