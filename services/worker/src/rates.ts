import type { HandlerCtx } from './scheduler.js';

/** Currencies shown next to Stars prices. Informational only (ledger.currency_rates.approximate = true). */
export const RATE_CURRENCIES = ['USD', 'UZS', 'KZT', 'KGS', 'TJS', 'RUB', 'TRY', 'AZN', 'EUR', 'GBP', 'AED', 'SAR', 'EGP', 'UAH', 'GEL', 'AMD', 'PLN', 'CHF', 'CAD', 'AUD'] as const;

/** USD -> rate of every currency. Primary: open.er-api.com (covers UZS/KZT); fallback: frankfurter.app (ECB only, no UZS). */
export async function fetchUsdRates(f: typeof fetch): Promise<{ rates: Record<string, number>; source: string }> {
  const attempts: [string, () => Promise<Record<string, number>>][] = [
    ['open.er-api.com', async () => {
      const r = await f('https://open.er-api.com/v6/latest/USD', { signal: AbortSignal.timeout(15_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = (await r.json()) as { result?: string; rates?: Record<string, number> };
      if (j.result !== 'success' || !j.rates) throw new Error('bad answer');
      return j.rates;
    }],
    ['frankfurter.app', async () => {
      const r = await f('https://api.frankfurter.app/latest?from=USD', { signal: AbortSignal.timeout(15_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = (await r.json()) as { rates?: Record<string, number> };
      if (!j.rates) throw new Error('bad answer');
      return j.rates;
    }],
  ];
  const errors: string[] = [];
  for (const [source, run] of attempts) {
    try { return { rates: { ...(await run()), USD: 1 }, source }; } catch (e) { errors.push(`${source}: ${e instanceof Error ? e.message : 'error'}`); }
  }
  throw new Error(`no exchange-rate source answered (${errors.join('; ')})`);
}

/** per_star(currency) = USD value of one Star x USD->currency rate. Both inputs are sanity-checked before anything is written. */
export async function refreshRates(c: HandlerCtx): Promise<number> {
  const enabled = (await c.port.query('core', 'select core.get_config($1) as v', ['rates.refresh_enabled']))[0]?.['v'];
  if (enabled === false) return 0;
  const usdPerStar = Number((await c.port.query('core', 'select core.get_config($1) as v', ['stars.usd_per_star']))[0]?.['v']);
  if (!(usdPerStar > 0.001 && usdPerStar < 0.1)) throw new Error('stars.usd_per_star must be between 0.001 and 0.1 USD');
  const { rates, source } = await fetchUsdRates(c.fetch ?? fetch);
  const out: Record<string, number> = {};
  for (const cur of RATE_CURRENCIES) {
    const r = rates[cur];
    if (typeof r === 'number' && r > 0 && Number.isFinite(r)) out[cur] = Number((usdPerStar * r).toPrecision(6));
  }
  if (Object.keys(out).length < 5) throw new Error('too few currencies in the rate feed; nothing written');
  const row = (await c.port.query('ledger', 'select ledger.set_rates($1::text::jsonb, $2) as n', [JSON.stringify(out), source]))[0];
  return Number(row?.['n'] ?? 0);
}
