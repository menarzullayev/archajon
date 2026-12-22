// One-off, offline: renders the three greeting look pictures (night, real, aurora) with the existing Remotion pipeline,
// from a SAMPLE tree with no real names. The PNGs are committed as static assets for the bot; this script is not a job.
// Run from the repo root: CHROME_EXECUTABLE="C:/Program Files/Google/Chrome/Application/chrome.exe" node_modules/.bin/tsx services/worker/scripts/render-look-pictures.ts
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { GREETING_LOOKS } from '@archajon/shared';
import { remotionPicture } from '../src/render.ts';

const OUT = resolve(import.meta.dirname, '../../bot/assets/greeting-looks');
const chrome = process.env.CHROME_EXECUTABLE;
if (!chrome) throw new Error('set CHROME_EXECUTABLE to a Chrome or Chromium binary');

// Generic sample names (no real person): Do'st A ... Do'st G, with a spread of scores.
const ornaments = [
  { name: "Do'st A", score: 10 }, { name: "Do'st B", score: 9 }, { name: "Do'st C", score: 8 },
  { name: "Do'st D", score: 6 }, { name: "Do'st E", score: 5 }, { name: "Do'st F", score: 3 }, { name: "Do'st G", score: 2 },
];

async function main() {
  mkdirSync(OUT, { recursive: true });
  const picture = remotionPicture({ browserExecutable: chrome });
  for (const look of GREETING_LOOKS) {
    const outPath = resolve(OUT, `${look}.png`);
    await picture.render({ outPath, title: 'Archa', lang: 'uz', total: ornaments.length, url: 'https://t.me/archajon_game', ornaments, look });
    console.log('rendered', look, outPath);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
