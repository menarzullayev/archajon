import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { evaluate, type Manifest } from '../scripts/ledger-coverage-lib.mjs';
import real from '../../../docs/admin/coverage.json' with { type: 'json' };

const ROOT = resolve(import.meta.dirname, '../../..');

describe('the real admin-tools coverage manifest', () => {
  const m = real as Manifest;
  const r = evaluate(m, ROOT);
  it('contains no false claim: every "ok" and "partial" cell points at evidence that exists (files, test names, caught mutations)', () => {
    expect(r.invalid).toEqual([]);
  });
  it('classifies every capability on every layer of its own layer list', () => {
    expect(m.layers).toContain('mutation');
    for (const c of m.capabilities) for (const l of m.layers!) expect(c.cells?.[l], `${c.id}/${l}`).toBeDefined();
  });
  it('every money- or security-critical capability has a mutation proof', () => {
    expect(r.moneyWithoutMutation).toEqual([]);
  });
});
