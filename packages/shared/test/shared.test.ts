import { describe, expect, it } from 'vitest';
import {
  POINT_PACKS, POINT_COSTS, PRO_SUBSCRIPTION, MAX_POINTS_PER_PURCHASE, findPack,
  ApplyEntryRequest, ReferralRequest, InvoicePayload, BaseConfig, publicUrl, links, EventSchemas,
} from '../src/index.js';

// Competitor reference: 5 pts = 22 Stars, 10 = 41, 25 = 97, 50 = 183, 100 = 344 (ARCHA.12.1).
const COMPETITOR_STARS: Record<number, number> = { 5: 22, 10: 41, 25: 97, 50: 183, 100: 344 };

describe('prices', () => {
  it('every pack is 10-20% cheaper than the competitor and Stars/point is non-increasing with size', () => {
    let prev = Infinity;
    for (const p of POINT_PACKS) {
      const ratio = p.stars / COMPETITOR_STARS[p.points]!;
      expect(ratio).toBeGreaterThan(0.8);
      expect(ratio).toBeLessThan(0.9);
      const per = p.stars / p.points;
      expect(per).toBeLessThanOrEqual(prev);
      prev = per;
    }
  });
  it('no pack exceeds the per-purchase point limit and ids are unique', () => {
    expect(new Set(POINT_PACKS.map((p) => p.id)).size).toBe(POINT_PACKS.length);
    for (const p of POINT_PACKS) expect(p.points).toBeLessThanOrEqual(MAX_POINTS_PER_PURCHASE);
  });
  it('Pro uses Telegram\'s only allowed subscription period (30 days)', () => {
    expect(PRO_SUBSCRIPTION.periodSeconds).toBe(30 * 24 * 3600);
  });
  it('all point costs are positive integers', () => {
    for (const v of Object.values(POINT_COSTS)) expect(Number.isInteger(v) && v > 0).toBe(true);
  });
  it('findPack returns undefined for an unknown id (negative)', () => {
    expect(findPack('pack_999')).toBeUndefined();
  });
});

describe('ledger contract', () => {
  const ok = { userId: 1, delta: 5, reason: 'referral', idempotencyKey: 'ref:1:2:abcdef' };
  it('accepts a valid request', () => expect(ApplyEntryRequest.safeParse(ok).success).toBe(true));
  it('rejects zero delta, unknown reason, short key, huge delta, non-integer (negatives)', () => {
    for (const bad of [{ ...ok, delta: 0 }, { ...ok, reason: 'free_money' }, { ...ok, idempotencyKey: 'x' }, { ...ok, delta: 1_000_000 }, { ...ok, delta: 1.5 }, { ...ok, userId: -1 }]) {
      expect(ApplyEntryRequest.safeParse(bad).success).toBe(false);
    }
  });
  it('invoice payload requires version 1', () => {
    expect(InvoicePayload.safeParse({ v: 1, kind: 'points_pack', itemId: 'pack_5', userId: 7 }).success).toBe(true);
    expect(InvoicePayload.safeParse({ v: 2, kind: 'points_pack', itemId: 'pack_5', userId: 7 }).success).toBe(false);
  });
});

describe('referral contract', () => {
  it('accepts a pair and rejects zero/negative/missing ids (negatives)', () => {
    expect(ReferralRequest.safeParse({ referrerId: 1, newUserId: 2 }).success).toBe(true);
    for (const bad of [{ referrerId: 0, newUserId: 2 }, { referrerId: 1, newUserId: -2 }, { referrerId: 1 }]) {
      expect(ReferralRequest.safeParse(bad).success).toBe(false);
    }
  });
});

describe('domain config (ARCHA.10: one place)', () => {
  it('accepts https without trailing slash and builds links from it', () => {
    const base = 'https://archajon.bugvector.uz';
    expect(BaseConfig.safeParse({ PUBLIC_BASE_URL: base }).success).toBe(true);
    expect(links.miniApp(base)).toBe('https://archajon.bugvector.uz/app/');
    expect(links.webhook('https://archajon.uz', 's3cret')).toBe('https://archajon.uz/tg/s3cret');
  });
  it('rejects http, trailing slash and relative paths (negatives)', () => {
    expect(BaseConfig.safeParse({ PUBLIC_BASE_URL: 'http://x.uz' }).success).toBe(false);
    expect(BaseConfig.safeParse({ PUBLIC_BASE_URL: 'https://x.uz/' }).success).toBe(false);
    expect(() => publicUrl('https://x.uz', 'api')).toThrow();
  });
});

describe('events', () => {
  it('rejects a score above 10 (negative)', () => {
    const bad = { treeId: crypto.randomUUID(), ownerId: 1, guesserId: 2, score: 11 };
    expect(EventSchemas['guess.submitted.v1'].safeParse(bad).success).toBe(false);
  });
});
