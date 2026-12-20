// decision 88: the first paint is a branded splash that needs no script (index.html), so an opening never starts on a blank dark screen.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');

describe('index.html splash', () => {
  it('draws the logo on the night background inside #root, before the module script runs', () => {
    expect(html).toMatch(/<div id="root"><div id="boot-splash"/);
    expect(html).toContain('splash-icon.svg');
    expect(html).toContain('radial-gradient(90% 55% at 50% 42%,#0f4a4a 0%,#042424 55%,#011414 100%)');
    expect(html.indexOf('boot-splash')).toBeLessThan(html.indexOf('src="/src/main.tsx"'));
  });
});
