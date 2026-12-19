import { describe, expect, it } from 'vitest';
import { ACTION_PACKS, CARD_DESIGN_STARS, LETTER_HINTS, LETTER_LIMITS, LETTER_UNLOCK_STARS, LOOK_PRICES, MARATHON_PRIZES, MAX_POINTS_PER_PURCHASE, POINT_COSTS, POINT_EARN, POINT_PACKS, PRICES_VERSION, PRO_POINTS, PRO_SUBSCRIPTION, REFUND_WINDOW_DAYS, SEND_POINTS_DAILY_LIMIT } from '../src/index.js';
import { readSnapshot, snapshotPath, UPDATE, writeSnapshot } from './snapshot.js';

interface PriceSnapshot { version: string; content: unknown }
const SNAP = 'prices.json';
const content = JSON.parse(JSON.stringify({
  packs: POINT_PACKS, costs: POINT_COSTS, letterStars: LETTER_UNLOCK_STARS, letterLimits: LETTER_LIMITS, letterHints: LETTER_HINTS, subscription: PRO_SUBSCRIPTION, proPoints: PRO_POINTS, card: { designStars: CARD_DESIGN_STARS, actionPacks: ACTION_PACKS }, looks: LOOK_PRICES, marathon: MARATHON_PRIZES, earn: POINT_EARN,
  limits: { sendPointsDaily: SEND_POINTS_DAILY_LIMIT, maxPerPurchase: MAX_POINTS_PER_PURCHASE, refundWindowDays: REFUND_WINDOW_DAYS },
})) as unknown;
const snap = readSnapshot<PriceSnapshot>(SNAP);
const VERSION = /^\d{4}-\d{2}-\d{2}\.[1-9]\d*$/;

describe('price contract: PRICES_VERSION and the committed snapshot (docs/shared/prices.json)', () => {
  it('PRICES_VERSION looks like YYYY-MM-DD.N', () => {
    expect(PRICES_VERSION).toMatch(VERSION);
  });
  it('a price change must bump PRICES_VERSION: same version with different prices fails', () => {
    if (!snap) return;
    if (snap.version === PRICES_VERSION) expect(content, 'prices changed but PRICES_VERSION did not: bump it (packages/shared/src/prices.ts)').toEqual(snap.content);
  });
  it('the version only moves forward', () => {
    if (!snap) return;
    expect(PRICES_VERSION >= snap.version, `PRICES_VERSION ${PRICES_VERSION} is older than the snapshot ${snap.version}`).toBe(true);
  });
  it('code and snapshot are identical (run with SHARED_SNAPSHOT_UPDATE=1 after bumping the version)', () => {
    if (UPDATE) {
      if (snap && snap.version === PRICES_VERSION && JSON.stringify(snap.content) !== JSON.stringify(content)) throw new Error('refusing to update: prices changed without a new PRICES_VERSION');
      writeSnapshot(SNAP, { version: PRICES_VERSION, content });
      return;
    }
    expect(snap, `${snapshotPath(SNAP)} is missing: run with SHARED_SNAPSHOT_UPDATE=1`).not.toBeNull();
    expect({ version: PRICES_VERSION, content }).toEqual(snap);
  });
});
