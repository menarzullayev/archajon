// Kazakh genitive of a name, for a default title like "Әлінің шыршасы" (owner-approved grammar, 2026-12-22).
// The suffix follows the LAST sound of the name:
//   after a vowel: -нің / -ның                       (Мереке -> Мерекенің, Әли -> Әлінің)
//   after a voiceless consonant (к қ п с т ш х һ ц ч ф): -тің / -тың   (Айдос -> Айдостың)
//   after any other consonant: -дің / -дың           (Гүлнәр -> Гүлнәрдің, Асқар -> Асқардың)
// The vowel of the suffix follows the LAST vowel of the name: back (а о ұ у ы) -> ы, front (ә ө ү і и е э) -> і.
// Anything the rule cannot read (Latin letters, digits, dots, underscores, no vowel) gives null: the caller shows the neutral form.

const CYR_NAME = /^[А-Яа-яЁёӘәІіҢңҒғҮүҰұҚқӨөҺһ]+$/u;
const KK_VOWELS = 'аәоөұүуіыиеэ';
const KK_BACK = 'аоұуы';
const VOICELESS = 'кқпстшхһцчф';

/** "Әли" -> "Әлінің", "Айдос" -> "Айдостың"; null when the name is not a plain Kazakh-alphabet word. */
export function kkGenitive(name: string): string | null {
  const n = name.trim();
  if (!CYR_NAME.test(n)) return null;
  const lower = n.toLocaleLowerCase('kk-KZ');
  const lastVowel = [...lower].reverse().find((ch) => KK_VOWELS.includes(ch));
  if (!lastVowel) return null;
  const last = lower.at(-1)!;
  const back = KK_BACK.includes(lastVowel);
  const vowel = back ? 'ы' : 'і';
  const consonant = !KK_VOWELS.includes(last);
  const consonantNoun = consonant && VOICELESS.includes(last) ? 'т' : 'д';
  const sound = consonant ? consonantNoun : 'н';
  return `${n}${sound}${vowel}ң`;
}
