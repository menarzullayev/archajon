import { describe, expect, it } from 'vitest';
import {
  CREDIT_ONLY_ENTRY_REASONS, ENTRY_REASONS, EntitlementsResponse, InvoiceRequest, InvoiceResponse, LEDGER_ERRORS, LEDGER_REASONS,
  MAX_POINTS_PER_PURCHASE, POINT_COSTS, POINT_EARN, POINT_PACKS, PromoRedeemRequest, REGIONS, REFUND_WINDOW_DAYS, RefundDecisionInput,
  RefundRequestInput, ReferralResponse, SEND_POINTS_DAILY_LIMIT, SpendRefundRequest, SpendRequest, SpendResponse, TransferRequest, ApplyEntryResponse,
  BaseConfig, links, publicUrl,
} from '../src/index.js';

const U = '0b0a2d36-4a4f-4d5e-9e0a-7d8f0a5b1c11';

describe('ledger request/response types: valid and invalid shapes', () => {
  it('SpendRequest: ids are lowercase snake, the key is 8..100 chars, unknown fields are refused (strict)', () => {
    expect(SpendRequest.safeParse({ userId: 1, itemId: 'ai_image', idempotencyKey: 'job:12345678', ref: 'job:1' }).success).toBe(true);
    for (const bad of [{ itemId: 'AI' }, { itemId: 'a' }, { idempotencyKey: 'short' }, { userId: 0 }, { ref: 'has space' }, { extra: 1 }])
      expect(SpendRequest.safeParse({ userId: 1, itemId: 'ai_image', idempotencyKey: 'job:12345678', ...bad }).success, JSON.stringify(bad)).toBe(false);
  });
  it('SpendResponse and ApplyEntryResponse never carry a negative balance', () => {
    expect(SpendResponse.safeParse({ charged: 2, balance: 3, duplicate: false }).success).toBe(true);
    expect(SpendResponse.safeParse({ charged: 2, balance: -1, duplicate: false }).success).toBe(false);
    expect(ApplyEntryResponse.safeParse({ entryId: 1, balance: -5, duplicate: false }).success).toBe(false);
    expect(SpendRefundRequest.safeParse({ userId: 1, idempotencyKey: 'short' }).success).toBe(false);
  });
  it('InvoiceRequest: lang is uz/ru/en and defaults to uz; item id format; strict', () => {
    expect(InvoiceRequest.parse({ userId: 1, itemId: 'pack_5' }).lang).toBe('uz');
    expect(InvoiceRequest.safeParse({ userId: 1, itemId: 'pack_5', lang: 'de' }).success).toBe(false);
    expect(InvoiceRequest.safeParse({ userId: 1, itemId: 'Pack 5' }).success).toBe(false);
    expect(InvoiceRequest.safeParse({ userId: 1, itemId: 'pack_5', treeId: 'nope' }).success).toBe(false);
    expect(InvoiceRequest.safeParse({ userId: 1, itemId: 'gift_x', treeId: U, ownerId: 2 }).success).toBe(true);
    expect(InvoiceResponse.safeParse({ invoiceId: U, link: 'not a url', stars: 1, expiresAt: 'x' }).success).toBe(false);
  });
  it('PromoRedeemRequest, TransferRequest, refund inputs: bounds and strictness', () => {
    expect(PromoRedeemRequest.safeParse({ userId: 1, code: 'NY-2027', country: 'UZ' }).success).toBe(true);
    for (const code of ['abc', 'has space', 'x'.repeat(33)]) expect(PromoRedeemRequest.safeParse({ userId: 1, code }).success, code).toBe(false);
    expect(PromoRedeemRequest.safeParse({ userId: 1, code: 'NY-2027', country: 'UZB' }).success).toBe(false);
    const t = { fromUserId: 1, toUserId: 2, amount: 5, idempotencyKey: 'transfer-1' };
    expect(TransferRequest.safeParse(t).success).toBe(true);
    for (const bad of [{ amount: 0 }, { amount: 51 }, { amount: 1.5 }, { idempotencyKey: 'x' }, { extra: true }]) expect(TransferRequest.safeParse({ ...t, ...bad }).success, JSON.stringify(bad)).toBe(false);
    expect(RefundRequestInput.safeParse({ userId: 1, telegramChargeId: '' }).success).toBe(false);
    expect(RefundDecisionInput.safeParse({ decidedBy: 1, decision: 'maybe' }).success).toBe(false);
    expect(RefundDecisionInput.safeParse({ decidedBy: 1, decision: 'approve' }).success).toBe(true);
  });
  it('ReferralResponse and EntitlementsResponse: closed enums', () => {
    expect(ReferralResponse.safeParse({ credited: false, reason: 'SELF_REFERRAL' }).success).toBe(true);
    expect(ReferralResponse.safeParse({ credited: false, reason: 'OTHER' }).success).toBe(false);
    expect(EntitlementsResponse.safeParse({ userId: 1, pro: { active: false }, items: [{ id: 'x', source: 'points' }] }).success).toBe(true);
    expect(EntitlementsResponse.safeParse({ userId: 1, pro: { active: false }, items: [{ id: 'x', source: 'free' }] }).success).toBe(false);
  });
  it('entry reasons: the POST /v1/entries subset is part of LEDGER_REASONS, the credit-only ones are part of it, reasons are unique', () => {
    for (const r of ENTRY_REASONS) expect((LEDGER_REASONS as readonly string[]).includes(r), r).toBe(true);
    for (const r of CREDIT_ONLY_ENTRY_REASONS) expect((ENTRY_REASONS as readonly string[]).includes(r), r).toBe(true);
    expect(new Set(LEDGER_REASONS).size).toBe(LEDGER_REASONS.length);
    expect((CREDIT_ONLY_ENTRY_REASONS as readonly string[]).includes('admin_adjust')).toBe(false);
  });
  it('LEDGER_ERRORS codes are AJ + 3 digits and unique', () => {
    for (const v of Object.values(LEDGER_ERRORS)) expect(v).toMatch(/^AJ\d{3}$/);
    expect(new Set(Object.values(LEDGER_ERRORS)).size).toBe(Object.keys(LEDGER_ERRORS).length);
  });
});

describe('prices and point rules', () => {
  it('point rules: limits, earn amounts and the refund window are the agreed values', () => {
    expect([SEND_POINTS_DAILY_LIMIT, MAX_POINTS_PER_PURCHASE, REFUND_WINDOW_DAYS]).toEqual([50, 100, 7]);
    expect(POINT_EARN).toEqual({ referral: 1, signup_bonus: 0 });
    expect(POINT_COSTS.ai_video).toBe(35);
    expect(POINT_PACKS.map((p) => p.id)).toEqual(['pack_5', 'pack_10', 'pack_25', 'pack_50', 'pack_100']);
  });
  it('a pack id is `pack_<points>` and a pack is never worth more than the purchase limit (so a gift of one pack fits a transfer cap of 50 only up to 50)', () => {
    for (const p of POINT_PACKS) expect(p.id).toBe(`pack_${p.points}`);
    expect(Math.max(...POINT_PACKS.map((p) => p.points))).toBe(MAX_POINTS_PER_PURCHASE);
  });
});

describe('config, links, regions', () => {
  it('links derive from the base: mini app, webhook and tree deep link', () => {
    const b = 'https://example.test';
    expect(links.miniApp(b)).toBe('https://example.test/app/');
    expect(links.webhook(b, 'abc123')).toBe('https://example.test/tg/abc123');
    expect(links.tree('archajon_bot', U)).toBe(`https://t.me/archajon_bot?startapp=tree_${U}`);
    expect(publicUrl(b, '/x')).toBe('https://example.test/x');
    expect(() => publicUrl(b, 'x')).toThrow('path must start with /');
  });
  it('BaseConfig refuses a missing value, http, a trailing slash and a non-URL', () => {
    expect(BaseConfig.safeParse({}).success).toBe(false);
    for (const u of ['http://example.test', 'https://example.test/', 'example.test', 'ftp://x.y']) expect(BaseConfig.safeParse({ PUBLIC_BASE_URL: u }).success, u).toBe(false);
    expect(BaseConfig.safeParse({ PUBLIC_BASE_URL: 'https://example.test' }).success).toBe(true);
  });
  it('REGIONS: 14 unique lowercase ascii ids (12 viloyat + Toshkent shahri + Qoraqalpogiston)', () => {
    expect(REGIONS).toHaveLength(14);
    expect(new Set(REGIONS).size).toBe(14);
    for (const r of REGIONS) expect(r).toMatch(/^[a-z]+(_[a-z]+)?$/);
  });
});
