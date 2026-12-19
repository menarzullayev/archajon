// Bundle-size budget (gzip bytes) for the built Mini App: fails the build when a chunk grows past its limit.
// Raise a limit only with a reason in docs/miniapp/STATUS.md. Run: node scripts/check-bundle.mjs (after `vite build`).
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const kB = 1000;
/** [file prefix, extension, max gzip bytes] */
export const BUDGETS = [
  ['index-', '.js', 304 * kB], // raised 300 -> 304 (2026-12-19 topics and question step, owner decisions 24-28: 29 texts x 7 languages in the shared dictionary; the screen itself became a lazy chunk, measured 300.5 kB; next step: load one language's dictionary instead of all 7); raised 290 -> 300 (2026-12-19 first screen: Phosphor Duotone tab icons ~5 kB + night home and 15 texts x 7 languages ~2.6 kB; main was already at 290.0 kB); raised 270 -> 290 (ARCHA.63: about 64 letters-in-chat texts x 7 languages in the shared dictionary, measured about 281 kB locally; the Cyrillic and Arabic texts gzip poorly); raised 255 -> 270 (ARCHA.62: the points screens of the bot chat, 54 texts x 7 languages in the shared dictionary that every app bundles, measured 267.7 kB); raised 252 -> 255 (ARCHA.57/58/60: /start menu, 5-step how-it-works, grouped /help and ~12 more shared texts x 7 languages, measured 253.4 kB on the CI runner); raised 250 -> 252 (ARCHA.56: 9 shared /start texts x 7 languages, measured 250.6 kB); raised 235 -> 250 (Stitch P1-P10: ~120 new texts x 7 languages in the shared dictionary + new screens; measured 248.3 kB); raised 233 -> 235 (ARCHA.50-W5/W5b: 30 texts x 7 languages); raised 230 -> 233 (ARCHA.51c: 32 retention texts x 7 languages + Tasks route, measured 230.8 kB); app shell, router, query, Telegram SDK, Radix kit, all 7 language dictionaries; raised 224 -> 230 (W6: 41 new texts x 7 languages for the leaderboard filters, share sheet and delete warning ~ +4.3 kB; the QR code and picture code are lazy chunks, outside this budget); raised 222 -> 224 (wallet history, ARCHA.50-W5); raised 215 -> 222 (tr + ar dictionaries and the Arabic plural/bidi code ~ +3.7 kB, see docs/miniapp/STATUS.md); raised 180 -> 200 (design) -> 215 (166 new texts x 5 languages ~ +14 kB; screens themselves are lazy chunks), see docs/miniapp/STATUS.md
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
  const files = readdirSync(dir).filter((n) => /\.(js|css)$/.test(n)).map((name) => ({ name, gzip: gzipSync(readFileSync(new URL(name, dir))).length }));
  for (const f of files) console.log(`${f.name}  ${(f.gzip / kB).toFixed(1)} kB gzip`);
  const problems = checkBudget(files);
  if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
  console.log('bundle budget: ok');
}
