// Every callback prefix belongs to one module. Two handlers with the same prefix make the first one swallow the other's buttons
// (2026-12-21: the gift reply's gr: took the greetings' gr: buttons, and "Tabrik yuborish" answered "eskirgan").
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(import.meta.dirname, '../src');
const PREFIX = /callbackQuery\(\/\^([a-z]+):/g;

describe('callback prefixes are not shared between modules', () => {
  it('no prefix is registered twice across the bot sources', () => {
    const owners = new Map<string, string[]>();
    for (const f of readdirSync(SRC).filter((x) => x.endsWith('.ts'))) {
      for (const m of readFileSync(join(SRC, f), 'utf8').matchAll(PREFIX)) owners.set(m[1]!, [...(owners.get(m[1]!) ?? []), f]);
    }
    const shared = [...owners].filter(([, files]) => files.length > 1);
    expect(shared).toEqual([]);
  });

  it('the greetings have their own prefix, and the gift reply keeps its own (gr:)', () => {
    const letters = readFileSync(join(SRC, 'letters.ts'), 'utf8');
    const gifts = readFileSync(join(SRC, 'gifts.ts'), 'utf8');
    expect(letters).toMatch(/callbackQuery\(\/\^tb:\//);
    expect(letters).not.toMatch(/callbackQuery\(\/\^gr:\//);
    expect(gifts).toMatch(/callbackQuery\(\/\^gr:\//);
  });
});
