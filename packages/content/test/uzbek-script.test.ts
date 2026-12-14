import { describe, expect, it } from 'vitest';
import { latn26ToLatn, latnToCyrl, latnToLatn26 } from '../src/uzbek-script.ts';
import { loadQuestions } from '../src/seed.ts';

describe('latnToLatn26 (2026 Latin alphabet, provisional)', () => {
  it.each([
    ["O'zbekiston", 'Özbekiston'], ["g'oya", 'ğoya'], ['choy', 'çoy'], ['Shahar', 'Şahar'], ['SHAHAR', 'ŞAHAR'], ['CHOY', 'ÇOY'],
    ["ko'p", 'köp'], ["qo'shiq", 'qöşiq'], ['Yangi yil', 'Yangi yil'], ["ma'no", "ma'no"], ["sa'y", "sa'y"],
  ])('%s -> %s', (src, out) => expect(latnToLatn26(src)).toBe(out));

  it("keeps a separating apostrophe: Is'hoq is not Işoq (negative)", () => {
    expect(latnToLatn26("Is'hoq")).toBe("Is'hoq");
    expect(latnToLatn26("Is'hoq")).not.toContain('ş');
  });
  it('ng is not a letter of the new alphabet and stays as written', () => expect(latnToLatn26('tong')).toBe('tong'));
  it('normalizes typographic apostrophes before o/g', () => {
    expect(latnToLatn26('O‘zbek')).toBe('Özbek');
    expect(latnToLatn26('gʻoya')).toBe('ğoya');
  });
  it('is lossless over the whole Uzbek question bank (round trip)', () => {
    const qs = loadQuestions('uz');
    expect(qs.length).toBeGreaterThanOrEqual(360);
    for (const q of qs) {
      for (const text of [q.body, ...q.options]) {
        const asciiApos = text.replace(/[‘’ʻʼ`´]/g, "'");
        expect(latn26ToLatn(latnToLatn26(asciiApos)), text).toBe(asciiApos);
      }
    }
  });
});

describe('latnToCyrl', () => {
  it.each([
    ["O'zbekiston", 'Ўзбекистон'], ['shahar', 'шаҳар'], ['choy', 'чой'], ["g'oya", 'ғоя'], ["ma'no", 'маъно'],
    ["yo'l", 'йўл'], ['yoz', 'ёз'], ['yulduz', 'юлдуз'], ['yaxshi', 'яхши'], ['yetti', 'етти'], ['eski', 'эски'], ['qalam', 'қалам'],
    ['tong', 'тонг'], ['Yangi yil', 'Янги йил'], ["Is'hoq", 'Исҳоқ'], ["bo'lmaydi", 'бўлмайди'], ['Archa', 'Арча'],
  ])('%s -> %s', (src, out) => expect(latnToCyrl(src)).toBe(out));

  it('keeps digits, punctuation and spaces unchanged', () => expect(latnToCyrl('10 ta, 2027!')).toBe('10 та, 2027!'));
  it('word-internal e stays е, only word-initial e becomes э (negative)', () => {
    expect(latnToCyrl('bola kelgan')).toContain('келган');
    expect(latnToCyrl('eng')).toBe('энг');
  });
  it('leaves no Latin letters behind on the question bank', () => {
    for (const q of loadQuestions('uz')) {
      for (const text of [q.body, ...q.options]) {
        const cyr = latnToCyrl(text.replace(/[‘’ʻʼ`´]/g, "'"));
        expect(cyr.match(/[A-Za-z]/g), `${text} -> ${cyr}`).toBeNull();
      }
    }
  });
});
