import { describe, expect, it } from 'vitest';
import { renderResultPicture, rowsOf, RESULT_PICTURE_MAX } from '../src/result-picture.js';

describe('result picture (idea 2+3)', () => {
  it('rows form a triangle that holds every ornament', () => {
    expect(rowsOf(0)).toEqual([]);
    expect(rowsOf(1)).toEqual([1]);
    expect(rowsOf(6)).toEqual([1, 2, 3]);
    expect(rowsOf(8)).toEqual([1, 2, 3, 2]);
    expect(rowsOf(60).reduce((a, b) => a + b, 0)).toBe(60);
  });
  it('the best score is drawn first (top row) and a hidden name is only the label passed in', () => {
    const svg = renderResultPicture({ title: 'Archa', lang: 'uz', total: 2, url: 'https://t.me/x', ornaments: [{ name: 'Ali', score: 4 }, { name: 'Anonim', score: 9 }] });
    expect(svg.indexOf('>9<')).toBeLessThan(svg.indexOf('>4<'));
    expect(svg).toContain('Anonim');
    expect(svg).toContain('>Ali<');
  });
  it('caps the ornaments and escapes every user text', () => {
    const many = Array.from({ length: RESULT_PICTURE_MAX + 20 }, (_, i) => ({ name: `<b>${i}</b>`, score: i % 11 }));
    const svg = renderResultPicture({ title: '<script>', lang: 'uz', total: 80, url: '"x"', ornaments: many });
    expect(svg).not.toContain('<script>');
    expect(svg).not.toContain('<b>');
    expect((svg.match(/<circle/g) ?? []).length).toBe(RESULT_PICTURE_MAX);
  });
});
