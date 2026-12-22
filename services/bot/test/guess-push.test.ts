// B3: the push for a friend's answer says the score out of 10 and the balls on the tree; it never names the answerer.
import { describe, expect, it } from 'vitest';
import { t } from '../src/i18n.js';
import { render, type QueuedNotification } from '../src/notifier.js';
import { BOT_TEXT_LANGS, botText } from '../src/bot-texts.js';

const note = (payload: Record<string, unknown>): QueuedNotification => ({ id: 1, userId: 2, kind: 'guess_received', payload: { treeId: '5a000000-0000-4000-8000-000000000001', ...payload } });

describe('guess_received push (B3)', () => {
  it('says the score and how many balls the tree has now, in the person\'s language', () => {
    const r = render(note({ score: 8, count: 5 }), 'https://x.test', 'en');
    expect(r!.text).toBe(t('en', 'nGuessReceived').replace('{score}', '8').replace('{total}', '10').replace('{n}', '5'));
    expect(r!.text).toContain('8/10');
    expect(r!.text).toContain('5');
  });

  it('the Uzbek text is the owner\'s wording: score out of 10 and "Archangda endi N ta shar"', () => {
    const r = render(note({ score: 8, count: 5 }), 'https://x.test', 'uz');
    expect(r!.text).toBe("🎄 Do'sting archangga javob berdi: 8/10! Archangda endi 5 ta shar.");
  });

  it('idea 1: a quick tree says the true total, never a number scaled to 10', () => {
    expect(render(note({ score: 7, total: 8, count: 2 }), 'https://x.test', 'uz')!.text).toBe("🎄 Do'sting archangga javob berdi: 7/8! Archangda endi 2 ta shar.");
    expect(render(note({ score: 9, total: 8 }), 'https://x.test', 'uz')!.text).toBe("🎄 Do'sting archangga javob berdi: 8/8!");
  });

  it('idea 47: a friend-answer push offers the digest; the digest says how many friends answered (no names) and offers "each one" back', () => {
    const r = render(note({ score: 8, count: 5 }), 'https://x.test', 'uz')!;
    expect(r.buttons!.at(-1)).toEqual([{ text: botText('uz', 'toDigest'), callbackData: 'gm:digest' }]);
    const d = render({ id: 2, userId: 2, kind: 'guess_digest', payload: { count: 9, lang: 'uz' } }, 'https://x.test', 'uz')!;
    expect(d.text).toBe("🎄 9 ta do'st archangga javob berdi!");
    expect(d.buttons!.at(-1)).toEqual([{ text: botText('uz', 'toEach'), callbackData: 'gm:each' }]);
    expect(render({ id: 3, userId: 2, kind: 'guess_digest', payload: { count: 'x' } }, 'https://x.test', 'en')!.text).toContain('1 friends');
    for (const l of ['uz', 'ru', 'en', 'kk', 'tg', 'tr', 'ar'] as const) expect(botText(l, 'digest'), l).toContain('{n}');
    expect([...BOT_TEXT_LANGS].sort()).toEqual(['ar', 'en', 'kk', 'ru', 'tg', 'tr', 'uz']);
  });

  it('never carries a name: the answerer stays anonymous', () => {
    const r = render(note({ score: 9, count: 3, name: 'Aziza', guesserName: 'Aziza' }), 'https://x.test', 'ru');
    expect(r!.text).not.toContain('Aziza');
  });

  it('an older push without a count falls back to the score alone', () => {
    const r = render(note({ score: 7 }), 'https://x.test', 'uz');
    expect(r!.text).toBe("🎄 Do'sting archangga javob berdi: 7/10!");
  });

  it('the score is kept inside 0..10 and the button still opens the Mini App', () => {
    const r = render(note({ score: 14, count: 2 }), 'https://x.test', 'uz');
    expect(r!.text).toContain('10/10');
    expect(r!.buttons?.[0]?.[0]).toMatchObject({ text: t('uz', 'btnOpen') });
  });

  it('every language has the count and score placeholders', () => {
    for (const l of ['uz', 'ru', 'en', 'kk', 'tg', 'tr', 'ar'] as const) {
      expect(t(l, 'nGuessReceived'), l).toContain('{score}');
      expect(t(l, 'nGuessReceived'), l).toContain('{n}');
      expect(t(l, 'nGuessReceivedShort'), l).toContain('{score}');
      expect(t(l, 'nGuessReceived'), l).toContain('{total}');
      expect(t(l, 'nGuessReceivedShort'), l).toContain('{total}');
    }
  });
});
