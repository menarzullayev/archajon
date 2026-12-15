import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import * as shared from '../src/index.js';
import { breakingChanges } from './breaking.js';
import { readSnapshot, snapshotPath, UPDATE, writeSnapshot } from './snapshot.js';

// The HTTP contract of services/ledger: every exported zod schema of ledger.ts plus its enums. Same rules as the events:
// a breaking change to a request/response needs a new endpoint version, not an edit in place.
const SCHEMAS = ['ApplyEntryRequest', 'ApplyEntryResponse', 'InvoicePayload', 'ReferralRequest', 'ReferralResponse', 'InvoiceRequest', 'InvoiceResponse', 'PromoRedeemRequest', 'TransferRequest', 'RefundRequestInput', 'RefundRequestByPaymentInput', 'RefundDecisionInput', 'SpendRequest', 'SpendResponse', 'SpendRefundRequest', 'EntitlementsResponse', 'ReferralSummaryResponse'] as const;
const current = {
  schemas: Object.fromEntries(SCHEMAS.map((n) => [n, z.toJSONSchema((shared as unknown as Record<string, z.ZodType>)[n]!)])),
  enums: { LEDGER_REASONS: shared.LEDGER_REASONS, ENTRY_REASONS: shared.ENTRY_REASONS, CREDIT_ONLY_ENTRY_REASONS: shared.CREDIT_ONLY_ENTRY_REASONS, LEDGER_ERRORS: shared.LEDGER_ERRORS },
};
const SNAP = 'ledger.schema.json';
const snap = readSnapshot<typeof current>(SNAP);
const asJson = (v: unknown) => JSON.parse(JSON.stringify(v)) as unknown;

describe('ledger contract snapshot (docs/shared/ledger.schema.json)', () => {
  it('every schema exported by ledger.ts is in the list above (a new one cannot dodge the snapshot)', () => {
    const exported = Object.entries(shared).filter(([, v]) => v instanceof z.ZodType).map(([k]) => k).filter((k) => ['ApplyEntry', 'Invoice', 'Referral', 'Promo', 'Transfer', 'Refund', 'Spend', 'Entitlements'].some((p) => k.startsWith(p)));
    expect(exported.filter((k) => !(SCHEMAS as readonly string[]).includes(k))).toEqual([]);
  });
  it('no schema or enum changed in a breaking way (no removed field, new required field, narrower type, removed reason)', () => {
    if (!snap) return;
    const bad = Object.keys(snap.schemas).flatMap((n) => breakingChanges(snap.schemas[n], (current.schemas as Record<string, unknown>)[n]).map((r) => `${n} ${r}`));
    const lost = (['LEDGER_REASONS', 'ENTRY_REASONS', 'CREDIT_ONLY_ENTRY_REASONS'] as const).flatMap((k) => (snap.enums[k] as readonly string[]).filter((v) => !(current.enums[k] as readonly string[]).includes(v)).map((v) => `${k} lost ${v}`));
    const lostErr = Object.keys(snap.enums.LEDGER_ERRORS).filter((k) => (current.enums.LEDGER_ERRORS as Record<string, string>)[k] !== (snap.enums.LEDGER_ERRORS as Record<string, string>)[k]).map((k) => `LEDGER_ERRORS.${k} changed`);
    expect([...bad, ...lost, ...lostErr]).toEqual([]);
  });
  it('code and snapshot are identical (run with SHARED_SNAPSHOT_UPDATE=1 after a reviewed, non-breaking change)', () => {
    if (UPDATE) { writeSnapshot(SNAP, current); return; }
    expect(snap, `${snapshotPath(SNAP)} is missing: run with SHARED_SNAPSHOT_UPDATE=1`).not.toBeNull();
    expect(asJson(current)).toEqual(snap);
  });
});
