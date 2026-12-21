// Idea 45 (owner decision 2026-12-21): a suffix glued to a name must not change how the name reads.
// "Anvar" + "ning" -> "Anvarning", but (a name with a dot, a digit, an emoji or another script) "narzullayev.me" + "ning" -> "narzullayev.me-ning", "Олег" + "ning" -> "Олег-ning", "Ali 🎄" + "ga" -> "Ali 🎄-ga".
// The Mini App also shows the name in its own colour (NamedText); the bot sends plain text, so there the hyphen alone keeps it readable.

/** Placeholders that hold a person's name (or a group's title) in the texts. */
export const NAME_VARS: readonly string[] = ['name', 'owner', 'who', 'nameGa'];

/** The name and a suffix written right after it: glued when the name ends in a letter of the suffix's own script, else after a hyphen. */
export function joinSuffix(name: string, suffix: string): string {
  if (!suffix) return name;
  // glued only to a plain name: letters of the suffix's own script, spaces, apostrophes and hyphens; a dot, a digit, an emoji or another script anywhere gets the hyphen
  const n = name.trimEnd();
  if (!n) return suffix;
  const script = /\p{Script=Cyrillic}/u.test(suffix[0]!) ? /^[\p{Script=Cyrillic}\s'’-]*\p{Script=Cyrillic}$/u : /^[\p{Script=Latin}\s'’ʻ-]*\p{Script=Latin}$/u;
  const sameScript = script.test(n);
  return sameScript ? `${n}${suffix}` : `${n}-${suffix}`;
}

const NAMED = /\{(\w+)\}([\p{L}'’]+)?/gu;
/** Fills `{var}` placeholders; a name placeholder followed by letters ("{name}ning") gets its suffix by joinSuffix. Unknown placeholders stay. */
export function fillNamed(text: string, vars: Record<string, string | number>, wrap: (v: string | number) => string = String): string {
  return text.replace(NAMED, (m, k: string, sfx: string | undefined) => {
    if (!(k in vars)) return m;
    if (sfx && NAME_VARS.includes(k) && typeof vars[k] === 'string') return wrap(joinSuffix(vars[k], sfx));
    return wrap(vars[k]!) + (sfx ?? '');
  });
}
