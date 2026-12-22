// Turkish and Kazakh genitives of a name (default tree titles): table tests, with the neutral fallback for what the rules cannot read.
import { describe, expect, it } from 'vitest';
import { kkGenitive } from '../src/kk-grammar.js';
import { trGenitive } from '../src/tr-grammar.js';

describe('trGenitive: apostrophe and vowel harmony by the last vowel of the name', () => {
  it.each([
    ['Ali', "Ali'nin"],     // vowel ending, i -> nin
    ['Ahmet', "Ahmet'in"],  // consonant ending, e -> in
    ['Umut', "Umut'un"],    // consonant ending, u -> un
    ['Ayşe', "Ayşe'nin"],   // vowel ending, e -> nin
    ['Ömer', "Ömer'in"],    // consonant ending, e -> in
    ['Gül', "Gül'ün"],      // consonant ending, ü -> ün
    ['Oğuz', "Oğuz'un"],
    ['Kadir', "Kadir'in"],
    ['Hasan', "Hasan'ın"],  // a -> ın
    ['ali', "ali'nin"],     // a Latin username in lower case
  ])('%s -> %s', (name, want) => {
    expect(trGenitive(name)).toBe(want);
  });
  it.each(['narzullayev.me', 'user_99', 'Ali2', 'Ali-K', '', '  ', 'Иван', 'bcdf'])('cannot read %j -> null (the neutral form is shown)', (name) => {
    expect(trGenitive(name)).toBeNull();
  });
});

describe('kkGenitive: -нің/-ның after a vowel, -дің/-дың after a voiced consonant, -тің/-тың after a voiceless one; the vowel follows the last vowel', () => {
  it.each([
    ['Әлі', 'Әлінің'],        // vowel ending, front -> нің
    ['Мереке', 'Мерекенің'],  // vowel ending, front
    ['Айдос', 'Айдостың'],    // voiceless с, back -> тың
    ['Гүлнәр', 'Гүлнәрдің'],  // voiced р, front -> дің
    ['Асқар', 'Асқардың'],    // voiced р, back -> дың
    ['Бауыржан', 'Бауыржандың'], // voiced н, back -> дың
    ['Қайрат', 'Қайраттың'],  // voiceless т, back -> тың
    ['Ерлан', 'Ерландың'],    // voiced н (a consonant, not a vowel): дың after the back vowel а
  ])('%s -> %s', (name, want) => {
    expect(kkGenitive(name)).toBe(want);
  });
  it.each(['narzullayev.me', 'user_99', 'Ali2', 'Ali', '', 'Ahmet', 'ааа1'])('cannot read %j -> null (the neutral form is shown)', (name) => {
    expect(kkGenitive(name)).toBeNull();
  });
});
