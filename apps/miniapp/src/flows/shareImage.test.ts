// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { qrMatrix, qrPath } from './qr.ts';
import { IMAGE_H, IMAGE_W, drawShareCard, renderShareImage, wrapLines } from './shareImage.ts';

const LINK = 'https://t.me/archajon_bot?startapp=tree_11111111-1111-4111-8111-111111111111';

describe('qr', () => {
  it('makes a square matrix with the three finder patterns and a path for exactly the dark modules', () => {
    const m = qrMatrix(LINK);
    expect(m.length).toBeGreaterThanOrEqual(21);
    expect(m.every((r) => r.length === m.length)).toBe(true);
    for (const [r, c] of [[0, 0], [0, m.length - 7], [m.length - 7, 0]] as const) expect(m[r]![c]).toBe(true); // corners of the finder squares
    expect(qrPath(m).split('M').length - 1).toBe(m.flat().filter(Boolean).length);
    expect(qrMatrix(LINK)).toEqual(m); // deterministic
    expect(qrMatrix('x')).not.toEqual(m);
  });
});

describe('wrapLines', () => {
  const measure = (s: string) => s.length * 10;
  it('wraps on words, keeps one long word whole, and ends with an ellipsis past the line limit', () => {
    expect(wrapLines(measure, 'aa bb cc', 50, 3)).toEqual(['aa bb', 'cc']);
    expect(wrapLines(measure, 'abcdefghijkl x', 50, 3)).toEqual(['abcdefghijkl', 'x']);
    expect(wrapLines(measure, 'aa bb cc dd ee ff', 50, 2)).toEqual(['aa bb', 'cc d…']);
    expect(wrapLines(measure, '   ', 50, 2)).toEqual([]);
  });
});

describe('story picture', () => {
  const ctx = () => new Proxy({ measureText: (s: string) => ({ width: s.length * 20 }), fillRect: vi.fn(), fillText: vi.fn() } as Record<string, unknown>, {
    get: (t, k: string) => (k in t ? t[k] : (t[k] = vi.fn())), set: (t, k: string, v) => { t[k] = v; return true; },
  }) as unknown as CanvasRenderingContext2D & { fillRect: ReturnType<typeof vi.fn>; fillText: ReturnType<typeof vi.fn> };
  it('draws the title, the link and one square per dark QR module on a story-sized canvas', () => {
    const c = ctx();
    drawShareCard(c, { title: 'Anvarning archasi', ownerName: 'Anvar', link: LINK, caption: 'Anvar archasi' });
    const texts = c.fillText.mock.calls.map((a) => a[0]);
    expect(texts).toContain('Anvarning archasi');
    expect(texts).toContain(LINK.replace('https://', ''));
    expect(c.fillRect.mock.calls.filter((a) => a[2] === a[3] && a[2] < 20)).toHaveLength(qrMatrix(LINK).flat().filter(Boolean).length);
    expect([IMAGE_W, IMAGE_H]).toEqual([1080, 1920]);
  });
  it('rejects when the browser has no canvas (the sheet then shows an error, not a broken picture)', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    await expect(renderShareImage({ title: 't', ownerName: 'o', link: LINK, caption: 'c' })).rejects.toThrow('NO_CANVAS');
  });
});
