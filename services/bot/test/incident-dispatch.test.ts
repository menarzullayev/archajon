// The one owner-alert sender: what is due goes to the owner's chat once, with the admin panel button for open incidents; a failed send stays due.
import { describe, expect, it } from 'vitest';
import { renderIncident, uzDuration } from '@archajon/shared/incidents';
import { dispatchIncidents } from '../src/incident-dispatch.js';

const row = (o: Record<string, unknown>) => ({ id: 7, kind: 'open', severity: 'critical', service: 'ledger', title: 'Pul tekshiruvi xato topdi: 2 ta tekshiruv', detail: 'checks: a, b', event_count: 1, first_seen_at: '2026-12-21T04:10:00Z', resolved_at: null, ...o });

function fakeSql(due: Record<string, unknown>[]) {
  const calls: { text: string; values: unknown[] }[] = [];
  const sql = ((strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join('?');
    calls.push({ text, values });
    return Promise.resolve(text.includes('incident_due') ? due : []);
  }) as never;
  return { sql, calls };
}

describe('incident dispatch', () => {
  it('sends each due open incident once, with the admin panel button, and records the message id', async () => {
    const { sql, calls } = fakeSql([row({})]);
    const sent: { chat: number; text: string; buttons?: unknown }[] = [];
    const n = await dispatchIncidents({ sql, ownerChatId: 77, adminUrl: 'https://admin.example.test/', send: async (chat, text, buttons) => { sent.push({ chat, text, buttons }); return 555; }, now: () => Date.parse('2026-12-21T04:20:00Z') });
    expect(n).toBe(1);
    expect(sent[0]!.chat).toBe(77);
    expect(sent[0]!.text).toBe('🔴 Pul tekshiruvi xato topdi: 2 ta tekshiruv\nBoshlandi: 21.12 09:10\n\nTexnik: checks: a, b');
    expect(sent[0]!.buttons).toEqual([[{ text: '🛠 Admin panelda ochish', url: 'https://admin.example.test/#/incidents/7' }]]);
    expect(calls.some((c) => c.text.includes('incident_sent') && c.values.includes(555))).toBe(true);
  });

  it('a recovery is sent without the admin button and marks the recovery as sent', async () => {
    const { sql, calls } = fakeSql([row({ kind: 'recovered', resolved_at: '2026-12-21T05:00:00Z' })]);
    const sent: { text: string; buttons?: unknown }[] = [];
    await dispatchIncidents({ sql, ownerChatId: 77, adminUrl: 'https://admin.example.test', send: async (_c, text, buttons) => { sent.push({ text, buttons }); return 1; }, now: () => 0 });
    expect(sent[0]!.text.startsWith('✅ Tuzaldi: Pul tekshiruvi xato topdi')).toBe(true);
    expect(sent[0]!.text).toContain('Uzilish davomiyligi: 50 daq');
    expect(sent[0]!.buttons).toBeUndefined();
    expect(calls.some((c) => c.text.includes('incident_sent') && c.values.includes('recovered'))).toBe(true);
  });

  it('a failed send is not recorded as sent: it stays due for the next pass', async () => {
    const { sql, calls } = fakeSql([row({})]);
    const n = await dispatchIncidents({ sql, ownerChatId: 77, send: async () => { throw new Error('telegram down'); } });
    expect(n).toBe(0);
    expect(calls.some((c) => c.text.includes('incident_send_failed'))).toBe(true);
    expect(calls.some((c) => c.text.includes('incident_sent'))).toBe(false);
  });
});

describe('incident text', () => {
  it('info has no icon; a repeat says how often and since when; durations read in Uzbek', () => {
    expect(renderIncident({ ...row({ severity: 'info', title: '💚 Archajon — hammasi yaxshi', event_count: 3 }) } as never, Date.parse('2026-12-21T06:00:00Z')).split('\n')[0]).toBe('💚 Archajon — hammasi yaxshi');
    expect(renderIncident(row({ event_count: 3 }) as never).split('\n')[1]).toBe('Takrorlandi: 3 marta · boshlandi: 21.12 09:10');
    expect(uzDuration(0, 45 * 60_000)).toBe('45 daq');
    expect(uzDuration(0, 150 * 60_000)).toBe('2 soat 30 daq');
    expect(uzDuration(0, 3 * 24 * 3600_000)).toBe('3 kun');
  });
});
