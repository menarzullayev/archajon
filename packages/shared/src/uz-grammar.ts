/**
 * The Uzbek dative ("-ga") for a person's name: after k the suffix is "-ka" (Alibek -> Alibekka), after q it is "-qa"
 * (Ishoq -> Ishoqqa); everything else takes "-ga". Names are taken as typed; only the last letter decides.
 * shortcut: no vowel-harmony or apostrophe rules (g', o'), upgrade when a real name needs them.
 */
export function uzDative(name: string): string {
  const n = name.trimEnd();
  const last = [...n].at(-1)?.toLowerCase();
  if (last === 'k') return `${n}ka`;
  if (last === 'q') return `${n}qa`;
  return `${n}ga`;
}
