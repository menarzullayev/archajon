import type { Page } from '@playwright/test';
import { MATRIX, ROLE_LETTER } from '../src/auth/matrix.ts';

// Mocked Telegram + mocked API: proves the admin UI's own behaviour (screens, the requests it sends, gating, errors), not the initData
// signature or the real role checks (services/api tests) and not a real device.
export const TOKEN = '22222222-2222-4222-8222-222222222222';
export function launchHash(): string {
  const init = 'query_id=AAH&user=%7B%22id%22%3A7%2C%22first_name%22%3A%22Anvar%22%2C%22language_code%22%3A%22uz%22%7D&auth_date=1700000000&signature=c2ln&hash=00';
  return `#tgWebAppData=${encodeURIComponent(init)}&tgWebAppVersion=8.0&tgWebAppPlatform=android&tgWebAppThemeParams=${encodeURIComponent(JSON.stringify({ bg_color: '#012727' }))}`;
}
const REVEALS: Record<string, string> = { 'users.card_show': 'user_card', 'support.ticket_show': 'support_ticket', 'moderation.letter_show': 'closed_letter', 'moderation.media_show': 'letter_media' };
export const catalogFor = (role: string) => {
  const letter = ROLE_LETTER[role as keyof typeof ROLE_LETTER];
  return Object.entries(MATRIX).filter(([, [, who]]) => who.includes(letter)).map(([name, [risk]]) => ({ name, risk, reveals: REVEALS[name] ?? null }));
};

// the dashboard (the first screen) reads these two; an unmocked answer must still have their shape or the page crashes while a test is already on its way elsewhere
const EMPTY: Record<string, unknown> = { 'system.status': { services: {}, failedSchedules: [] }, 'extras.owner_stats': { live: {}, rollups: [], funnel: [] } };
export interface Calls { actions: Record<string, any>[]; other: { method: string; path: string; body: unknown }[] }
type Results = Record<string, unknown | ((input: Record<string, any>) => unknown)>;
/** Answers /v1/* like the real API's runner does: low = done; medium/high need a reason; high = prepare then confirm (single use). */
export async function mockApi(page: Page, role: string, results: Results = {}, extra: Record<string, { status?: number; json: unknown }> = {}): Promise<Calls> {
  const calls: Calls = { actions: [], other: [] };
  const pending = new Map<string, { name: string; input: Record<string, any> }>();
  await page.route('**/v1/**', async (r) => {
    const req = r.request();
    const path = new URL(req.url()).pathname;
    const key = `${req.method()} ${path}`;
    if (extra[key]) { calls.other.push({ method: req.method(), path, body: req.method() === 'GET' ? null : req.postDataJSON() }); return r.fulfill({ status: extra[key]!.status ?? 200, json: extra[key]!.json }); }
    if (key === 'POST /v1/auth') { calls.other.push({ method: 'POST', path, body: req.postDataJSON() }); return r.fulfill({ json: { token: 'sess.sig', expiresIn: 3600, user: { id: 7, firstName: 'Anvar', languageCode: 'uz', region: null, isNew: false } } }); }
    if (key === 'GET /v1/admin/actions') return r.fulfill({ json: { role, actions: catalogFor(role) } });
    if (key !== 'POST /v1/admin/actions') return r.fulfill({ status: 404, json: { error: 'NOT_FOUND' } });
    const b = req.postDataJSON() as Record<string, any>;
    calls.actions.push(b);
    const err = (status: number, error: string) => r.fulfill({ status, json: { error } });
    const done = (name: string, input: Record<string, any>) => { const v = results[name]; return r.fulfill({ json: { status: 'done', action: name, result: typeof v === 'function' ? (v as (i: Record<string, any>) => unknown)(input) : (v ?? EMPTY[name] ?? {}) } }); };
    if (b['cancel']) { pending.delete(b['cancel']); return r.fulfill({ json: { status: 'cancelled' } }); }
    if (b['confirm']) {
      const p = pending.get(b['confirm']);
      if (!p) return err(409, 'CONFIRM_INVALID');
      pending.delete(b['confirm']);
      return done(p.name, p.input);
    }
    const meta = MATRIX[b['name']];
    if (!meta) return err(404, 'UNKNOWN_ACTION');
    if (!meta[1].includes(ROLE_LETTER[role as keyof typeof ROLE_LETTER])) return err(403, 'FORBIDDEN');
    if (meta[0] !== 'low' && String(b['reason'] ?? '').trim().length < 3) return err(400, 'REASON_REQUIRED');
    if (meta[0] === 'high') {
      const token = pending.size === 0 ? TOKEN : crypto.randomUUID();
      pending.set(token, { name: b['name'], input: b['input'] ?? {} });
      return r.fulfill({ json: { status: 'pending', token, expiresAt: new Date(Date.now() + 300_000).toISOString(), action: b['name'], risk: 'high', preview: b['input'] ?? {} } });
    }
    return done(b['name'], b['input'] ?? {});
  });
  return calls;
}
