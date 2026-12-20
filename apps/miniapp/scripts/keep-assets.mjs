// Keeps the hashed chunks of the last builds in dist/assets (owner decision 96). Vite runs with emptyOutDir off: a tab that was
// opened before a deploy still asks for its old lazy chunks, so they stay on disk for the last KEEP builds, and the rest is pruned.
// Run after `vite build`: node scripts/keep-assets.mjs
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export const KEEP = 3;

/** The files this build produced, from vite's manifest (entry, lazy chunks, css). */
export function currentFiles(manifest) {
  const out = new Set();
  for (const entry of Object.values(manifest)) {
    if (entry.file) out.add(entry.file);
    for (const css of entry.css ?? []) out.add(css);
    for (const asset of entry.assets ?? []) out.add(asset);
  }
  return [...out].sort();
}

/** Newest first; at most KEEP builds; returns the new history and the set of files to keep. */
export function nextHistory(history, current, keep = KEEP) {
  const next = [current, ...history].slice(0, keep);
  return { history: next, keep: new Set(next.flat()) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dist = fileURLToPath(new URL('../dist/', import.meta.url));
  const manifestPath = join(dist, '.vite', 'manifest.json');
  const historyPath = join(dist, '.asset-history.json');
  if (!existsSync(manifestPath)) { console.error('keep-assets: no vite manifest (build with build.manifest on)'); process.exit(1); }
  const current = currentFiles(JSON.parse(readFileSync(manifestPath, 'utf8')));
  const history = existsSync(historyPath) ? JSON.parse(readFileSync(historyPath, 'utf8')) : [];
  const { history: next, keep } = nextHistory(history, current);
  let removed = 0;
  for (const name of readdirSync(join(dist, 'assets'))) {
    const rel = `assets/${name}`;
    if (!keep.has(rel)) { rmSync(join(dist, 'assets', name)); removed += 1; }
  }
  writeFileSync(historyPath, JSON.stringify(next, null, 1));
  // the files of this build alone: the bundle budget reads these, not the kept older chunks
  writeFileSync(join(dist, '.build-assets.json'), JSON.stringify(current.map((f) => f.replace(/^assets\//, ''))));
  console.log(`keep-assets: ${current.length} files in this build, ${keep.size} kept (last ${next.length} builds), ${removed} pruned`);
}
