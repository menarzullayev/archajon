import { describe, expect, it } from 'vitest';
import { LANGS, SHARE_CARD_KINDS, escapeXml, renderShareCard, type ShareCardKind } from '../src/index.js';

const base = { kind: 'story' as ShareCardKind, lang: 'uz' as const, title: 'Mening archam', level: 'silver', guessCount: 12, url: 'https://t.me/archajon_game/app?startapp=t1' };

describe('share cards (B4 item 2)', () => {
  it('renders every kind in every language as an SVG of the right size', () => {
    for (const kind of SHARE_CARD_KINDS) for (const lang of LANGS) {
      const svg = renderShareCard({ ...base, kind, lang });
      expect(svg.startsWith('<svg')).toBe(true);
      expect(svg.trimEnd().endsWith('</svg>')).toBe(true);
      expect(svg).toContain(kind === 'story' ? 'width="1080" height="1920"' : kind === 'og' ? 'width="1200" height="630"' : 'width="600" height="600"');
    }
  });

  it('puts the tree numbers into the card in the chosen language', () => {
    expect(renderShareCard({ ...base, lang: 'uz' })).toContain('12 ta do&apos;st');
    expect(renderShareCard({ ...base, lang: 'ru' })).toContain('12 друзей');
    expect(renderShareCard({ ...base, lang: 'en', guessCount: 2 })).toContain('2 friends');
  });

  it('escapes a title that tries to inject markup or a script (negative case)', () => {
    const svg = renderShareCard({ ...base, title: '<script>alert(1)</script> & "x"' });
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;x&quot;');
  });

  it('cuts a very long title to 60 characters', () => {
    const svg = renderShareCard({ ...base, title: 'a'.repeat(200) });
    expect(svg).toContain('a'.repeat(60));
    expect(svg).not.toContain('a'.repeat(61));
  });

  it('escapeXml covers the five XML characters and leaves plain text alone', () => {
    expect(escapeXml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&apos;');
    expect(escapeXml('Archa 2027')).toBe('Archa 2027');
  });

  it('is deterministic: the same numbers give the same bytes', () => {
    expect(renderShareCard(base)).toBe(renderShareCard(base));
  });
});
