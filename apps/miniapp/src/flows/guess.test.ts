import { describe, expect, it } from 'vitest';
import { guessBody, parseTreeParam } from './guess.ts';

const ID = '11111111-1111-4111-8111-111111111111';
describe('deep link', () => {
  it('reads tree_<uuid> and rejects everything else', () => {
    expect(parseTreeParam(`tree_${ID}`)).toBe(ID);
    expect(parseTreeParam(`tree_${ID.toUpperCase()}`)).toBe(ID);
    for (const bad of [null, undefined, '', 'tree_', 'tree_abc', `ref_${ID}`, `tree_${ID}/../x`, `tree_${ID}x`]) expect(parseTreeParam(bad)).toBeNull();
  });
});
describe('guessBody', () => {
  const ten = Array.from({ length: 10 }, (_, i) => i % 4);
  it('sends the typed name, trimmed and capped at 32', () => {
    expect(guessBody(ten, '  Dilnoza ', false, 'Anonim')).toEqual({ answers: ten, displayName: 'Dilnoza' });
    expect(guessBody(ten, 'x'.repeat(40), false, 'Anonim')!.displayName).toHaveLength(32);
  });
  it('hide-name sends only the anonymous label, never the real name', () => {
    const b = guessBody(ten, 'Dilnoza', true, 'Anonim')!;
    expect(b.displayName).toBe('Anonim');
    expect(JSON.stringify(b)).not.toContain('Dilnoza');
  });
  it('refuses a missing answer or an empty name', () => {
    expect(guessBody([...ten.slice(0, 9), null], 'A', false, 'Anonim')).toBeNull();
    expect(guessBody(ten.slice(0, 9), 'A', false, 'Anonim')).toBeNull();
    expect(guessBody(ten, '   ', false, 'Anonim')).toBeNull();
  });
});
