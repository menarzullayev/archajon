import { describe, expect, it } from 'vitest';
// @ts-expect-error plain build script, no types
import { currentFiles, KEEP, nextHistory } from '../scripts/keep-assets.mjs';

// owner decision 96: the chunks of the last builds stay for tabs opened before a deploy
describe('keep-assets', () => {
  it('lists the files of one build from vite\'s manifest (entry, lazy chunks, css, assets)', () => {
    const files = currentFiles({
      'index.html': { file: 'assets/index-AAA.js', css: ['assets/index-AAA.css'], assets: ['assets/font-1.woff2'] },
      'src/screens/Board.tsx': { file: 'assets/Board-BBB.js' },
    });
    expect(files).toEqual(['assets/Board-BBB.js', 'assets/font-1.woff2', 'assets/index-AAA.css', 'assets/index-AAA.js']);
  });

  it('keeps the newest KEEP builds and drops the older ones', () => {
    expect(KEEP).toBe(3);
    let h: string[][] = [];
    for (const build of [['a'], ['b'], ['c'], ['d']]) h = nextHistory(h, build).history;
    expect(h).toEqual([['d'], ['c'], ['b']]);
    expect([...nextHistory(h, ['e']).keep].sort()).toEqual(['c', 'd', 'e']);
  });
});
