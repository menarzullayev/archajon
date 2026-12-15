import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const ROOT = resolve(import.meta.dirname, '../../..');
/** Every .ts file under `dir` (relative to the repo root), skipping node_modules. */
export function tsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const d of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    if (d.name === 'node_modules') continue;
    const rel = `${dir}/${d.name}`;
    if (d.isDirectory()) out.push(...tsFiles(rel)); else if (d.name.endsWith('.ts')) out.push(rel);
  }
  return out;
}
export const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8');
