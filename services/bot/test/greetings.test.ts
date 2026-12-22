// Greetings (ideas 16-18): the kinds, the names, the three ready texts, the numbered text screen, and the envelope.
import { describe, expect, it } from 'vitest';
import { LANGS } from '@archajon/shared';
import { defaultName, envelopeText, GREETING_KINDS, isGreetingKind, kindButtons, readyTexts, textsView } from '../src/greetings.js';
import { t } from '../src/i18n.js';
import { fillNamed } from '@archajon/shared';

describe('greetings (ideas 16-18)', () => {
  it('six recipient kinds, the same in every language; anything else is refused', () => {
    expect([...GREETING_KINDS]).toEqual(['mother', 'father', 'sweetheart', 'friend', 'teacher', 'other']);
    expect(isGreetingKind('mother')).toBe(true);
    expect(isGreetingKind('boss')).toBe(false);
  });

  it.each(LANGS)('%s: three ready texts per kind, each a real text; the name is filled for every kind', (l) => {
    for (const k of GREETING_KINDS) {
      const texts = readyTexts(l, k);
      expect(texts).toHaveLength(3);
      for (const x of texts) expect(x.trim().length).toBeGreaterThan(10);
      expect(defaultName(l, k).trim().length).toBeGreaterThan(0);
    }
  });

  it('the kind screen: six kinds, two per row, each one a callback of its own kind', () => {
    const rows = kindButtons('uz');
    expect(rows).toHaveLength(3);
    expect(rows.flat().map((b) => (b as { callbackData: string }).callbackData)).toEqual(GREETING_KINDS.map((k) => `tb:n:${k}`));
  });

  it('the text screen numbers the three texts and offers the three picks and the own text', () => {
    const v = textsView('ru', 'friend');
    for (const [i, x] of readyTexts('ru', 'friend').entries()) expect(v.text).toContain(`${i + 1}. ${x}`);
    expect(v.buttons[0]!.map((b) => (b as { callbackData: string }).callbackData)).toEqual(['tb:x:friend:0', 'tb:x:friend:1', 'tb:x:friend:2']);
    expect((v.buttons[1]![0] as { callbackData: string }).callbackData).toBe('tb:own:friend');
  });

  it('the envelope names the recipient and the sender, in the recipient\'s own words', () => {
    expect(envelopeText('uz', { name: 'Onajonim', sender: 'Ali' })).toContain('Onajonim');
    expect(envelopeText('uz', { name: 'Onajonim', sender: 'Ali' })).toContain('Ali');
  });
});

describe('the sender\'s words match the real moment, and a name takes no glued suffix', () => {
  it.each(LANGS)('%s: the time is 1 January 00:00 (the moment letters open), never 31 December', (l) => {
    for (const k of ['grWhenNy', 'grLineNy'] as const) {
      const text = t(l, k);
      expect(text).toContain('00:00');
      expect(text).not.toMatch(/31/);
      expect(text).toMatch(/(^|\D)1(\D|$)/);
    }
  });
  it.each(LANGS)('%s: a sender with a dot in the name (narzullayev.me) is not followed by a glued letter', (l) => {
    const sender = 'narzullayev.me';
    for (const k of ['grEnvelope', 'grOpened'] as const) {
      const text = fillNamed(t(l, k), { name: 'Onajonim', sender });
      expect(text).toContain(sender);
      expect(text).not.toMatch(new RegExp(sender.replace(/\./g, '\\.') + '\\p{L}', 'u'));
    }
  });
});
