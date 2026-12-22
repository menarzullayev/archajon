// The bot's adapter to the API: the claim answer keeps the greeting's look (zod must not strip it; that was the bug that sent night to everyone).
import { describe, expect, it } from 'vitest';
import { httpApi } from '../src/http-ports.js';

describe('the claim answer keeps the greeting look', () => {
  it.each(['night', 'real', 'aurora'])('%s comes through the adapter unchanged', async (look) => {
    const body = { status: 'claimed', id: 9, anonymous: false, opensAt: '2027-01-01T00:00:00.000Z', greeting: { kind: 'mother', name: 'Onajonim', opensNow: true, reminderRequested: false, look, sender: 'Aziz' } };
    const fetchImpl = (async () => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;
    const api = httpApi('http://api.test', 'k'.repeat(32), fetchImpl);
    const r = await api.letters.linkClaim(1, 'cUb9ITRxpx0xlv0O', { firstName: 'Aziz' });
    expect(r.greeting?.look).toBe(look);
  });
});
