// @vitest-environment node
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script without types
import { BUDGETS, checkBudget } from '../scripts/check-bundle.mjs';

describe('bundle budget check', () => {
  const ok = [{ name: 'index-a.js', gzip: 1000 }, { name: 'index-a.css', gzip: 1000 }, { name: 'Finance-a.js', gzip: 1000 }];
  it('passes inside the limits and fails on an oversized or missing chunk', () => {
    expect(checkBudget(ok, BUDGETS)).toEqual([]);
    expect(checkBudget([{ ...ok[0], gzip: 267_000 }, ok[1]], BUDGETS)).toHaveLength(1);
    expect(checkBudget([ok[1], ok[2]], BUDGETS)[0]).toMatch(/missing/);
    expect(checkBudget([ok[0], ok[1], { name: 'Users-a.js', gzip: 41_000 }], BUDGETS)).toHaveLength(1);
  });
});
