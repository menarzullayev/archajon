// Size budget (gzip bytes) of the built landing: fails the build when a file grows past its limit.
// The first screen must stay light: the page, its script and its stylesheet are small; the 3D scene (three.js) is a lazy chunk that only capable devices download.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const kB = 1000;
/** [file prefix, extension, max gzip bytes] */
export const BUDGETS = [
  ['main-', '.js', 6 * kB],
  ['main-', '.css', 10 * kB],
  ['glow-scene-', '.js', 170 * kB], // lazy: three.js + post-processing, measured 150 kB
];

/** `files` is [{ name, gzip }]; returns one line per broken or missing budget. */
export function checkBudget(files, budgets = BUDGETS) {
  const out = [];
  for (const [prefix, ext, max] of budgets) {
    const hits = files.filter((f) => f.name.startsWith(prefix) && f.name.endsWith(ext));
    if (hits.length === 0) out.push(`missing: no ${prefix}*${ext} in the build (budget cannot be checked)`);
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
