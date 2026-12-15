// Builds the static legal pages: legal/<kind>.<lang>.md -> <out>/<kind>/<lang>.html (+ <kind>/legal.css). Usage: tsx scripts/build-legal.ts [outDir]  (default services/api/legal-dist)
// Refuses to build when a text lacks the current version, still has a draft marker, or a language differs in structure from English.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { LANGS, LEGAL_KINDS } from '@archajon/shared';
import { problemsOf, renderCss, renderPage, renderMarkdown, shapeOf } from '../src/legal-render.ts';

const root = resolve(import.meta.dirname, '../../..');
const out = resolve(process.argv[2] ?? join(root, 'services/api/legal-dist'));
const md = (k: string, l: string): string => readFileSync(join(root, 'legal', `${k}.${l}.md`), 'utf8').replace(/\r\n/g, '\n');

const bad: string[] = [];
for (const k of LEGAL_KINDS) for (const l of LANGS) {
  for (const p of problemsOf(md(k, l))) bad.push(`legal/${k}.${l}.md ${p}`);
  if (shapeOf(md(k, l)) !== shapeOf(md(k, 'en'))) bad.push(`legal/${k}.${l}.md has a different structure from legal/${k}.en.md`);
}
if (bad.length) { console.error(bad.join('\n')); process.exit(1); }

rmSync(out, { recursive: true, force: true });
const css = renderCss(JSON.parse(readFileSync(join(root, 'docs/design/tokens.json'), 'utf8')));
for (const k of LEGAL_KINDS) {
  mkdirSync(join(out, k), { recursive: true });
  writeFileSync(join(out, k, 'legal.css'), css);
  for (const l of LANGS) {
    const titles = Object.fromEntries(LEGAL_KINDS.map((o) => [o, renderMarkdown(md(o, l)).title])) as Record<(typeof LEGAL_KINDS)[number], string>;
    writeFileSync(join(out, k, `${l}.html`), renderPage(k, l, md(k, l), titles));
  }
}
console.log(`legal pages: ${LEGAL_KINDS.length * LANGS.length} in ${out}`);
