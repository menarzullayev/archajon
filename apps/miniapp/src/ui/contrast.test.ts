// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const tokens = JSON.parse(readFileSync(new URL('../../../../docs/design/tokens.json', import.meta.url), 'utf8')) as { color: Record<'dark' | 'light', Record<string, string>> };
const lum = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
};
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };

// WCAG AA: 4.5 for text, 3 for UI shapes. Finding: dark danger-contrast on danger is 3.68, so danger is never a background for small text (OfflineBanner uses a border); owner decides whether to darken the token.
const TEXT: [string, string][] = [['text', 'bg'], ['text', 'surface'], ['text', 'surface-2'], ['text-muted', 'bg'], ['text-muted', 'surface'], ['primary-contrast', 'primary'], ['accent-contrast', 'accent']];
describe('design tokens meet WCAG AA contrast', () => {
  for (const theme of ['dark', 'light'] as const) {
    it.each(TEXT)(`${theme}: %s on %s >= 4.5`, (fg, bg) => { expect(ratio(tokens.color[theme][fg]!, tokens.color[theme][bg]!)).toBeGreaterThanOrEqual(4.5); });
    it(`${theme}: danger-contrast on danger >= 3 (large text / icons only)`, () => { expect(ratio(tokens.color[theme]['danger-contrast']!, tokens.color[theme].danger!)).toBeGreaterThanOrEqual(3); });
    it(`${theme}: focus ring on bg >= 3`, () => { expect(ratio(tokens.color[theme].focus!, tokens.color[theme].bg!)).toBeGreaterThanOrEqual(3); });
  }
});
