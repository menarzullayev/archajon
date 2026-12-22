/**
 * The Uzbek dative ("-ga") for a person's name: after k the suffix is "-ka" (Alibek -> Alibekka), after q it is "-qa"
 * (Ishoq -> Ishoqqa); everything else takes "-ga". Names are taken as typed; only the last letter decides.
 * shortcut: no vowel-harmony or apostrophe rules (g', o'), upgrade when a real name needs them.
 */
import { joinSuffix } from './name-suffix.js';

export function uzDative(name: string): string {
  const n = name.trimEnd();
  const last = [...n].at(-1)?.toLowerCase();
  return joinSuffix(n, last === 'k' ? 'ka' : last === 'q' ? 'qa' : 'ga');   // a name that does not end in a Latin letter gets a hyphen (idea 45)
}

/** The Uzbek genitive ("-ning") of a person's name: Alibek -> Alibekning. Same hyphen rule as uzDative (idea 45). */
export function uzGenitive(name: string): string {
  return joinSuffix(name.trimEnd(), 'ning');
}
