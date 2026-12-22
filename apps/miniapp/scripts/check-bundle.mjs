// Bundle-size budget (gzip bytes) for the built Mini App: fails the build when a chunk grows past its limit.
// Raise a limit only with a reason in docs/miniapp/STATUS.md. Run: node scripts/check-bundle.mjs (after `vite build`).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const kB = 1000;
/** [file prefix, extension, max gzip bytes] */
export const BUDGETS = [
  ['index-', '.js', 204 * kB], // lowered 211 -> 204 (2026-12-22 bot-only texts moved out of the entry: 210.06 -> 202.41 kB, freed ~7.6 kB; budget keeps ~1.6 kB headroom); lowered 304 -> 209 (one language's shared dictionary in the entry, the other six are lazy chunks; measured 205.4 kB); raised 210 -> 211 (2026-12-22 /raqam bot search: the bot's find strings in the shared dictionary, measured 210.06 kB; raised 209 -> 210 (2026-12-22 live countdown in the saved zone: shared time helpers in the entry, measured 209.1 kB)
  ['glowScene-', '.js', 170 * kB], // lazy: three.js + bloom postprocessing, the glowing tree (2026-12-19; replaced the r3f TreeScene, 242.6 -> 150.8 kB measured)
  ['index-', '.css', 13 * kB], // raised 12 -> 13 (Stitch P1-P10, measured 12.0 kB)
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
  // the files of this build (keep-assets writes the list): older chunks kept for open tabs are not budgeted
  const listPath = new URL('../dist/.build-assets.json', import.meta.url);
  const only = existsSync(listPath) ? new Set(JSON.parse(readFileSync(listPath, 'utf8'))) : null;
  const files = readdirSync(dir).filter((n) => /\.(js|css)$/.test(n) && (!only || only.has(n))).map((name) => ({ name, gzip: gzipSync(readFileSync(new URL(name, dir))).length }));
  for (const f of files) console.log(`${f.name}  ${(f.gzip / kB).toFixed(1)} kB gzip`);
  const problems = checkBudget(files);
  if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
  console.log('bundle budget: ok');
}
