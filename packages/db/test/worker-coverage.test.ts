import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { evaluate, checkEvidence, LAYERS, type Cell, type Manifest } from '../scripts/worker-coverage-lib.mjs';
import real from '../../../docs/worker/coverage.json' with { type: 'json' };

const ROOT = resolve(import.meta.dirname, '../../..');

describe('the real worker coverage manifest', () => {
  const r = evaluate(real as Manifest, ROOT);
  it('contains no false claim: every "ok" and "partial" cell points at evidence that exists', () => {
    expect(r.invalid).toEqual([]);
  });
  it('classifies every capability on every layer', () => {
    for (const c of (real as Manifest).capabilities) for (const l of LAYERS) expect(c.cells?.[l], `${c.id}/${l}`).toBeDefined();
  });
});

describe('coverage checker', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cov-'));
  mkdirSync(join(dir, 'a'));
  writeFileSync(join(dir, 'a', 'x.sql'), 'create table t (id int); -- exactly 50 credited');
  const cap = (cells: Record<string, Cell>, money = false): Manifest => ({ capabilities: [{ id: 'T1', name: 'x', moneyCritical: money, cells }] });
  const all = (over: Record<string, unknown> = {}): Record<string, Cell> => ({ ...Object.fromEntries(LAYERS.map((l) => [l, { status: 'na', why: 'test' }])), ...over }) as Record<string, Cell>;

  it('evidence kinds: file, grep and test must really exist', () => {
    expect(checkEvidence('file:a/x.sql', dir).ok).toBe(true);
    expect(checkEvidence('file:a/nope.sql', dir).ok).toBe(false);
    expect(checkEvidence('grep:a/x.sql::create table t', dir).ok).toBe(true);
    expect(checkEvidence('grep:a/x.sql::create table missing', dir).ok).toBe(false);
    expect(checkEvidence('test:a/x.sql::exactly 50 credited', dir).ok).toBe(true);
    expect(checkEvidence('weird:thing', dir).ok).toBe(false);
    expect(checkEvidence('grep:a/x.sql', dir).ok).toBe(false);
  });
  it('an "ok" cell with no evidence, or with evidence that is not there, is reported as invalid', () => {
    const r = evaluate(cap(all({ handler: { status: 'ok' }, input: { status: 'ok', evidence: ['file:a/missing'] }, role: { status: 'ok', evidence: ['file:a/x.sql'] } })), dir);
    expect(r.invalid.map((x) => x.split(':')[0])).toEqual(['T1/handler', 'T1/input']);
    expect(r.ok).toBe(1);
  });
  it('a layer that is not mentioned counts as a gap, "na" needs a reason, "partial" needs a note', () => {
    const r = evaluate(cap({ handler: { status: 'na' }, input: { status: 'partial', evidence: ['file:a/x.sql'] } }), dir);
    expect(r.invalid).toEqual(expect.arrayContaining(['T1/handler: na needs a reason', 'T1/input: partial needs a note']));
    expect(r.gaps).toContain('T1/role');
  });
  it('percent counts only applicable cells that are ok with valid evidence', () => {
    const r = evaluate(cap(all({ handler: { status: 'ok', evidence: ['file:a/x.sql'] }, input: { status: 'gap' } })), dir);
    expect([r.applicable, r.ok, r.percent]).toEqual([2, 1, 50]);
  });
  it('a money-critical row needs a mutation proof; a normal row does not', () => {
    expect(evaluate(cap(all({ mutation: { status: 'gap' } }), true), dir).moneyWithoutMutation).toEqual(['T1']);
    expect(evaluate(cap(all({ mutation: { status: 'ok', evidence: ['file:a/x.sql'] } }), true), dir).moneyWithoutMutation).toEqual([]);
    expect(evaluate(cap(all({ mutation: { status: 'gap' } }), false), dir).moneyWithoutMutation).toEqual([]);
  });
});
