import { describe, expect, it } from 'vitest';
import { fillNamed, joinSuffix } from './name-suffix.js';
import { uzDative } from './uz-grammar.js';

describe('a name with a suffix (idea 45)', () => {
  it.each([
    ['Anvar', 'ning', 'Anvarning'], ['narzullayev.me', 'ning', 'narzullayev.me-ning'], ['Олег', 'ning', 'Олег-ning'], ['Олег', 'нинг', 'Олегнинг'],
    ['Ali 🎄', 'ga', 'Ali 🎄-ga'], ['user_2025', 'dan', 'user_2025-dan'], ['Zarina ', 'ni', 'Zarinani'], ['أحمد', 'ning', 'أحمد-ning'],
  ])('%s + %s = %s', (n, s, out) => expect(joinSuffix(n, s)).toBe(out));
  it('fills a text: only name placeholders get the rule, counts and other words are untouched', () => {
    expect(fillNamed("{name}ning archasi: {n} ta shar", { name: 'narzullayev.me', n: 3 })).toBe("narzullayev.me-ning archasi: 3 ta shar");
    expect(fillNamed("{name}ning archasi", { name: 'Anvar' })).toBe('Anvarning archasi');
    expect(fillNamed("{region}dan {who}", { region: 'Samarqand', who: 'x.y' })).toBe('Samarqanddan x.y');
    expect(fillNamed('{missing}ga', {})).toBe('{missing}ga');
  });
  it('the dative follows the same rule', () => {
    expect(uzDative('Alibek')).toBe('Alibekka');
    expect(uzDative('narzullayev.me')).toBe('narzullayev.me-ga');
  });
});
