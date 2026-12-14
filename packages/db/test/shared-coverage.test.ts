import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { evaluate, LAYERS, type Manifest } from '../scripts/shared-coverage-lib.mjs';
import real from '../../../docs/shared/coverage.json' with { type: 'json' };

const ROOT = resolve(import.meta.dirname, '../../..');

describe('the real shared coverage manifest', () => {
  const r = evaluate(real as Manifest, ROOT);
  it('contains no false claim: every "ok" and "partial" cell points at evidence that exists (files, tests, mutation results)', () => {
    expect(r.invalid).toEqual([]);
  });
  it('classifies every capability on every layer and uses the shared layer list', () => {
    expect((real as Manifest).layers).toEqual(LAYERS);
    for (const c of (real as Manifest).capabilities) for (const l of LAYERS) expect(c.cells?.[l], `${c.id}/${l}`).toBeDefined();
  });
  it('covers every event topic of EventSchemas with its own row (a new topic cannot be forgotten)', async () => {
    const { EventSchemas } = await import('../../shared/src/events.js');
    const names = (real as Manifest).capabilities.map((c) => c.name);
    for (const t of Object.keys(EventSchemas)) expect(names.some((n) => n.includes(t)), t).toBe(true);
  });
  it('the mutation catalogue points only at files and "find" texts that exist exactly once', async () => {
    const { readFileSync } = await import('node:fs');
    const cat = JSON.parse(readFileSync(resolve(ROOT, 'docs/shared/mutations.json'), 'utf8')) as { mutations: { id: string; file: string; find: string }[] };
    for (const m of cat.mutations) {
      const src = readFileSync(resolve(ROOT, m.file), 'utf8').replace(/\r\n/g, '\n');
      expect(src.split(m.find.replace(/\r\n/g, '\n')).length - 1, m.id).toBe(1);
    }
  });
});
