// Replays a successful payment the ledger did not accept (the bot logs one JSON line "ledger paid failed after retries; replay ...").
// Usage:  INTERNAL_HMAC_KEY=... LEDGER_URL=http://127.0.0.1:8031 node scripts/replay-paid.ts '<the JSON from the log line>'
// The ledger is idempotent on the Telegram charge id: replaying a payment that was already credited answers {duplicate:true} and changes nothing.
import { z } from 'zod';
import { createHmac } from 'node:crypto';

const Paid = z.object({
  userId: z.number().int().positive(), telegramChargeId: z.string().min(1).max(200), providerChargeId: z.string().max(200).optional(),
  invoicePayload: z.string().max(1000), totalAmount: z.number().int(), subscriptionExpirationDate: z.number().int().positive().optional(), isRecurring: z.boolean().optional(),
});

// Same format as src/hmac.ts (`${timestamp}.${rawBody}`); written out here so the script runs with plain `node` and no build step.
const headers = (key: string, body: string) => {
  const ts = String(Math.floor(Date.now() / 1000));
  return { 'content-type': 'application/json', 'x-internal-timestamp': ts, 'x-internal-signature': createHmac('sha256', key).update(`${ts}.${body}`).digest('hex') };
};

export async function replayPaid(json: string, o: { key: string; ledgerUrl: string; fetchImpl?: typeof fetch }): Promise<{ duplicate: boolean }> {
  const body = JSON.stringify(Paid.parse(JSON.parse(json)));
  const res = await (o.fetchImpl ?? fetch)(`${o.ledgerUrl}/v1/stars/paid`, { method: 'POST', headers: headers(o.key, body), body, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`ledger refused the replay (HTTP ${res.status})`);
  return z.object({ duplicate: z.boolean() }).loose().parse(await res.json());
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('replay-paid.ts')) {
  const key = process.env['INTERNAL_HMAC_KEY'], ledgerUrl = process.env['LEDGER_URL'] ?? 'http://127.0.0.1:8031', json = process.argv[2];
  if (!key || !json) { console.error('usage: INTERNAL_HMAC_KEY=... [LEDGER_URL=...] node scripts/replay-paid.ts \'<json>\''); process.exit(2); }
  replayPaid(json, { key, ledgerUrl }).then((r) => console.log(r.duplicate ? 'already credited (duplicate): nothing changed' : 'credited'), (e) => { console.error(e instanceof Error ? e.message : 'failed'); process.exit(1); });
}
