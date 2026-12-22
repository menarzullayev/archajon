// docs/design/tokens.json -> src/styles/tokens.css (CSS variables; dark is the default, light via data-theme="light").
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../../../', import.meta.url);
export const TOKENS_JSON = fileURLToPath(new URL('docs/design/tokens.json', root));
export const TOKENS_CSS = fileURLToPath(new URL('apps/miniapp/src/styles/tokens.css', root));

const vars = (prefix, o) => Object.entries(o).map(([k, v]) => `  --${prefix}-${k}: ${v};`).join('\n');
// idea 53: text sizes in rem, so the "Katta" text setting (a larger root font size) scales every text token at once
const rem = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, /^\d+(\.\d+)?px$/.test(v) ? `${parseFloat(v) / 16}rem` : v]));

export function buildTokensCss(t) {
  const shared = [['font', t.font], ['text', rem(t.text)], ['size', t.size], ['space', t.space], ['radius', t.radius], ['elevation', t.elevation], ['border', t.border], ['motion', t.motion]].map(([k, o]) => vars(k, o)).join('\n');
  return `/* GENERATED from docs/design/tokens.json by scripts/gen-tokens.mjs. Do not edit. */
:root,
[data-theme='dark'] {
  color-scheme: dark;
${vars('c', t.color.dark)}
${shared}
}
[data-theme='light'] {
  color-scheme: light;
${vars('c', t.color.light)}
}
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeFileSync(TOKENS_CSS, buildTokensCss(JSON.parse(readFileSync(TOKENS_JSON, 'utf8'))));
}
