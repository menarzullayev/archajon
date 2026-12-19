// Bundle-size budget (gzip bytes) for the built Mini App: fails the build when a chunk grows past its limit.
// Raise a limit only with a reason in docs/admin/STATUS.md. Run: node scripts/check-bundle.mjs (after `vite build`).
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const kB = 1000;
/** [file prefix, extension, max gzip bytes] */
export const BUDGETS = [
  ['index-', '.js', 263 * kB], // raised 260 -> 263 (topics on the night scene, decisions 24-28: 28 texts x 7 languages in the shared dictionary, measured 260.7 kB); raised 256 -> 260 (home buttons and notifications centre, owner decisions 11-23: 24 texts x 7 languages in the shared dictionary, measured 257.9 kB); raised 254 -> 256 (onboarding v2: 2 first-screen texts x 7 languages in the shared dictionary, measured 254.0 kB); raised 252 -> 254 (letters by link: 34 texts x 7 languages in the shared dictionary, measured 252.8 kB); raised 237 -> 252 (ARCHA.63: about 64 letters-in-chat texts x 7 languages in the shared dictionary, measured 248 kB locally); raised 224 -> 237 (ARCHA.62: the points screens of the bot chat, 54 texts x 7 languages in the shared dictionary that every app bundles, measured 234.8 kB); raised 222 -> 224 (ARCHA.58/60: 5-step how-it-works, grouped /help and 3 buttons x 7 languages in the shared dictionary, measured 222.8 kB); raised 220 -> 222 (ARCHA.56: 9 shared /start texts x 7 languages, measured 220.2 kB); raised 205 -> 220 (Stitch P1-P10: ~120 new texts x 7 languages in the shared dictionary + new screens; measured 218.1 kB); raised 203 -> 205 (ARCHA.50-W5/W5b: 30 shared texts x 7 languages); raised 200 -> 203 (ARCHA.51c: 32 shared retention texts x 7 languages, measured 202.2 kB); raised 195 -> 200 for W6 (41 new shared texts x 7 languages, measured 198.3 kB); raised 180 -> 195 for ARCHA.36 (tr + ar: shared dictionaries and the admin dictionaries, measured 191.7 kB); entry: React 19, router, query, Telegram SDK, shared i18n + errors (all 7 languages), shell, login; measured 157 kB, 174.5 kB after the Mini App screens added 166 shared texts x 5 languages (the admin bundles the whole shared dictionary); screens are lazy chunks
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
