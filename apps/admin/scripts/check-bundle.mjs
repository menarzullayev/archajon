// Bundle-size budget (gzip bytes) for the built Mini App: fails the build when a chunk grows past its limit.
// Raise a limit only with a reason in docs/admin/STATUS.md. Run: node scripts/check-bundle.mjs (after `vite build`).
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const kB = 1000;
/** [file prefix, extension, max gzip bytes] */
export const BUDGETS = [
  ['index-', '.js', 174 * kB], // back to 174: the admin app loads only its error texts (packages/shared/src/i18n/errors/*), so new strings no longer grow it. Earlier: raised 174 -> 175 (greetings: two greeting error texts in the default dictionary, +56 B gzip, 2026-12-21); raised 173 -> 174 (owner alert incident center: incident keys in the entry dictionary, +130 B gzip, 2026-12-21); raised 172 -> 173 (Qurilmalar, docs/admin/STATUS.md); raised 171 -> 172 (Qorbobo); raised 170 -> 171 (decision 101); lowered 263 -> 170 (one language's shared dictionary in the entry, the other six are lazy chunks; measured 166.1 kB)
  ['*', '.js', 40 * kB], // every lazy screen chunk
  ['index-', '.css', 10 * kB],
];

/** `files` is [{ name, gzip }]; returns one line per broken or missing budget. */
export function checkBudget(files, budgets = BUDGETS) {
  const out = [];
  for (const [prefix, ext, max] of budgets) {
    const hits = files.filter((f) => (prefix === '*' ? !f.name.startsWith('index-') : f.name.startsWith(prefix)) && f.name.endsWith(ext));
    if (hits.length === 0 && prefix !== '*') out.push(`missing: no ${prefix}*${ext} in the build (budget cannot be checked)`);
    for (const f of hits) if (f.gzip > max) out.push(`over budget: ${f.name} is ${f.gzip} B gzip, limit ${max} B`);
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = new URL('../dist/assets/', import.meta.url);
  const files = readdirSync(dir).filter((n) => /\.(js|css)$/.test(n)).map((name) => ({ name, gzip: gzipSync(readFileSync(new URL(name, dir))).length }));
  for (const f of files) console.log(`${f.name}  ${(f.gzip / kB).toFixed(1)} kB gzip`);
  const problems = checkBudget(files);
  if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
  console.log('bundle budget: ok');
}
