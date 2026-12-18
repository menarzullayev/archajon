// After `vite build`: turns dist/.vite/manifest.json into one static HTML file per language (dist/pages/<lang>.html) with the QR code of the bot link drawn into it.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import qrcode from 'qrcode-generator';
import { BOT_URL, renderPage, type Assets } from '../src/page.ts';
import { LANDING_LANGS } from '../src/texts.ts';

const dist = resolve(import.meta.dirname, '../dist');
type Entry = { file: string; css?: string[]; isEntry?: boolean };
const manifest = JSON.parse(readFileSync(join(dist, '.vite/manifest.json'), 'utf8')) as Record<string, Entry>;
const entry = manifest['src/main.ts'];
if (!entry?.file) throw new Error('vite manifest has no src/main.ts entry');
const assets: Assets = { js: `/l/${entry.file}`, css: (entry.css ?? []).map((f) => `/l/${f}`) };

const q = qrcode(0, 'M');
q.addData(BOT_URL);
q.make();
const size = q.getModuleCount();
const qrPath = Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) => (q.isDark(y, x) ? `M${x} ${y}h1v1h-1z` : '')).join('')).join('');

mkdirSync(join(dist, 'pages'), { recursive: true });
for (const lang of LANDING_LANGS) writeFileSync(join(dist, 'pages', `${lang}.html`), renderPage({ lang, qrPath, qrSize: size, assets }));
console.log(`landing pages: ${LANDING_LANGS.length} in ${join(dist, 'pages')} (js ${assets.js}, css ${assets.css.join(' ')})`);
