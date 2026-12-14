/**
 * Uzbek script conversion (ARCHA.19 G2). Source text is the CURRENT Latin orthography (o', g', sh, ch, ng, tutuq ').
 *
 * - latnToLatn26: the 2026 Latin alphabet reported by news sources (law signed 2026-10-21): o'->ö, g'->ğ, sh->ş, ch->ç.
 *   The OFFICIAL text was not read and the effective date is reported inconsistently: treat as provisional.
 * - latnToCyrl: standard Uzbek Latin->Cyrillic correspondence. Loan-word spellings and some proper names are NOT handled
 *   (a rule-based converter cannot know them): output is marked origin='transliteration' and may be corrected by hand.
 */

const APOS = /['‘’ʻʼ`´]/;
const isApos = (c: string | undefined): boolean => c !== undefined && APOS.test(c);
const isLetter = (c: string | undefined): boolean => c !== undefined && /\p{L}/u.test(c);
const isUpper = (c: string): boolean => c !== c.toLowerCase();
const caseLike = (src: string, out: string): string => (isUpper(src) ? out.toUpperCase() : out);

/** o' / g' written with an apostrophe are letters; the apostrophe after any other letter is the tutuq sign. */
function isLetterApostrophe(prev: string | undefined, apos: string | undefined): boolean {
  return isApos(apos) && prev !== undefined && /[oOgG]/.test(prev);
}

export function latnToLatn26(text: string): string {
  const out: string[] = [];
  const t = [...text];
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    const n = t[i + 1];
    const low = c.toLowerCase();
    if ((low === 'o' || low === 'g') && isLetterApostrophe(c, n)) {
      out.push(caseLike(c, low === 'o' ? 'ö' : 'ğ'));
      i++;
      continue;
    }
    // digraphs sh / ch (an apostrophe in between, as in "Is'hoq", means two separate letters and never matches here)
    if ((low === 's' || low === 'c') && n !== undefined && n.toLowerCase() === 'h') {
      out.push(low === 's' ? (isUpper(c) ? 'Ş' : 'ş') : (isUpper(c) ? 'Ç' : 'ç'));
      i++;
      continue;
    }
    out.push(isApos(c) ? "'" : c);
  }
  return out.join('');
}

/** Inverse of latnToLatn26 (used to test that the forward conversion is lossless). */
export function latn26ToLatn(text: string): string {
  return text
    .replaceAll('ö', "o'").replaceAll('Ö', "O'").replaceAll('ğ', "g'").replaceAll('Ğ', "G'")
    .replaceAll('ş', 'sh').replaceAll('Ş', 'Sh').replaceAll('ç', 'ch').replaceAll('Ç', 'Ch');
}

const CYR: Record<string, string> = {
  a: 'а', b: 'б', d: 'д', f: 'ф', g: 'г', h: 'ҳ', i: 'и', j: 'ж', k: 'к', l: 'л', m: 'м', n: 'н', o: 'о', p: 'п',
  q: 'қ', r: 'р', s: 'с', t: 'т', u: 'у', v: 'в', x: 'х', y: 'й', z: 'з', c: 'ц', w: 'в', e: 'е',
};

export function latnToCyrl(text: string): string {
  const out: string[] = [];
  const t = [...text];
  const wordStart = (i: number) => !isLetter(t[i - 1]) && !isApos(t[i - 1]);
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    const n = t[i + 1];
    const nn = t[i + 2];
    const low = c.toLowerCase();
    const up = (s: string) => caseLike(c, s);

    if ((low === 'o' || low === 'g') && isLetterApostrophe(c, n)) { out.push(up(low === 'o' ? 'ў' : 'ғ')); i++; continue; }
    if (low === 's' && n?.toLowerCase() === 'h') { out.push(up('ш')); i++; continue; }
    if (low === 'c' && n?.toLowerCase() === 'h') { out.push(up('ч')); i++; continue; }
    if (low === 'n' && n?.toLowerCase() === 'g' && !isApos(nn)) {
      // ng is a digraph, but "n'g" (apostrophe) and the rare n+g across morphemes stay separate: only the plain pair merges
      out.push(up('н'), isUpper(n) ? 'Г' : 'г'); i++; continue;
    }
    if (low === 'y') {
      const nl = n?.toLowerCase();
      if (nl === 'o' && isApos(nn)) { out.push(up('й')); continue; }           // yo' = й + ў
      if (nl === 'o') { out.push(up('ё')); i++; continue; }
      if (nl === 'u') { out.push(up('ю')); i++; continue; }
      if (nl === 'a') { out.push(up('я')); i++; continue; }
      if (nl === 'e' && wordStart(i)) { out.push(up('е')); i++; continue; }      // word-initial ye -> е
    }
    if (low === 'e' && wordStart(i)) { out.push(up('э')); continue; }
    if (isApos(c)) {
      const p = t[i - 1]?.toLowerCase(); const nx = n?.toLowerCase();
      if ((p === 's' || p === 'c') && nx === 'h') continue;                      // separates s|h or c|h: no sign in Cyrillic
      out.push('ъ'); continue;                                                    // tutuq
    }
    const m = CYR[low];
    out.push(m !== undefined ? up(m) : c);
  }
  return out.join('');
}
