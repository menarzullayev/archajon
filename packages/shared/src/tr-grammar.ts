// Turkish genitive of a name, for a default title like "Ali'nin ağacı" (owner-approved grammar, 2026-12-22).
// The apostrophe is always written after a name. Harmony follows the LAST vowel of the name:
//   after a consonant: -in / -ın / -un / -ün   after a vowel: -nin / -nın / -nun / -nün
// Anything the rule cannot read (digits, dots, underscores, other scripts, no vowel) gives null: the caller shows the neutral form.

const LATIN_NAME = /^[A-Za-zÇĞİÖŞÜçğıöşü]+$/u;
const TR_VOWELS = 'aeıioöuü';
const HARMONY: Record<string, string> = { a: 'ın', ı: 'ın', e: 'in', i: 'in', o: 'un', u: 'un', ö: 'ün', ü: 'ün' };

/** "Ali" -> "Ali'nin", "Ahmet" -> "Ahmet'in", "Umut" -> "Umut'un"; null when the name is not a plain Turkish-alphabet word. */
export function trGenitive(name: string): string | null {
  const n = name.trim();
  if (!LATIN_NAME.test(n)) return null;
  const lower = n.toLocaleLowerCase('tr-TR');
  const last = [...lower].reverse().find((ch) => TR_VOWELS.includes(ch));
  if (!last) return null;
  const endsInVowel = TR_VOWELS.includes(lower.at(-1)!);
  const suffix = endsInVowel ? 'n' + HARMONY[last]! : HARMONY[last]!;
  return `${n}'${suffix}`;
}
