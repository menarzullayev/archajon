import { beforeEach, describe, expect, it, vi } from 'vitest';
import { markStale, refusedSession, renewSession, RENEW_MARGIN_MS, setRenewer, setToken, tokenFresh } from './session.ts';

// owner decision 96: the session renews itself; the root cause was a token that ran out after 15 minutes with no renewal.
beforeEach(() => { setRenewer(null); setToken(null); });

describe('session freshness', () => {
  it('a token is fresh until the renew margin before its expiry, and not after', () => {
    setToken('t', 900, 1_000_000);
    expect(tokenFresh(1_000_000)).toBe(true);
    expect(tokenFresh(1_000_000 + 900_000 - RENEW_MARGIN_MS - 1)).toBe(true);
    expect(tokenFresh(1_000_000 + 900_000 - RENEW_MARGIN_MS + 1)).toBe(false);   // about to expire: renew before the request
    expect(tokenFresh(1_000_000 + 900_000 + 1)).toBe(false);                    // expired
  });

  it('no token is never fresh; a refused token is stale at once', () => {
    expect(tokenFresh()).toBe(false);
    setToken('t', 900);
    expect(tokenFresh()).toBe(true);
    markStale();
    expect(tokenFresh()).toBe(false);
  });
});

describe('renewSession', () => {
  it('without a way to renew (outside Telegram) it reports false', async () => {
    await expect(renewSession()).resolves.toBe(false);
  });

  it('concurrent renewals share one exchange', async () => {
    const exchange = vi.fn(async () => { setToken('new', 900); return true; });
    setRenewer(exchange);
    const [a, b, c] = await Promise.all([renewSession(), renewSession(), renewSession()]);
    expect([a, b, c]).toEqual([true, true, true]);
    expect(exchange).toHaveBeenCalledTimes(1);
  });

  it('a failed exchange reports false instead of throwing, and a later renewal tries again', async () => {
    const exchange = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(true);
    setRenewer(exchange);
    await expect(renewSession()).resolves.toBe(false);
    await expect(renewSession()).resolves.toBe(true);
    expect(exchange).toHaveBeenCalledTimes(2);
  });
});

describe('a refused session', () => {
  it('renews at once, but at most once per 30 seconds', async () => {
    const exchange = vi.fn(async () => { setToken('new', 900); return true; });
    setRenewer(exchange);
    setToken('old', 900, 0);
    refusedSession(1_000_000);
    refusedSession(1_005_000);
    await renewSession();
    expect(exchange).toHaveBeenCalledTimes(1);
    refusedSession(1_040_000);
    await new Promise((r) => setTimeout(r, 0));
    expect(exchange).toHaveBeenCalledTimes(2);
  });
});
