// Idea 43: a person with several trees sees which tree a push is about; with one tree the push stays as it was.
import { describe, expect, it } from 'vitest';
import { LANGS, t } from '../src/i18n.js';
import { render } from '../src/notifier.js';
import { botText } from '../src/bot-texts.js';

const text = (kind: string, payload: Record<string, unknown>, lang: 'uz' | 'ar' = 'uz') => render({ id: 1, userId: 2, kind, payload }, 'https://x.test', lang)!.text;

describe('the tree topic line', () => {
  it('several trees: the topic name in the person\'s language on guess, gift and letter pushes', () => {
    for (const [kind, payload] of [['guess_received', { score: 8, count: 5 }], ['gift_received', {}], ['letter_received', { hint: null }]] as const) {
      const plain = text(kind, payload);
      expect(text(kind, { ...payload, treeTopic: 'family' }), kind).toBe(`${plain}\n🌲 Archa: Oila`);
      expect(text(kind, { ...payload, treeTopic: 'family' }, 'ar'), kind).toContain(t('ar', 'uiTopicFamily'));
    }
  });
  it('negative: no topic, an unknown topic, or a push about something else adds nothing', () => {
    expect(text('guess_received', { score: 8, count: 5 })).not.toContain('🌲');
    expect(text('guess_received', { score: 8, count: 5, treeTopic: 'politics' })).not.toContain('🌲');
    expect(text('guess_received', { score: 8, count: 5, treeTopic: 'constructor' })).not.toContain('🌲');
    expect(text('export_ready', { treeTopic: 'family' })).not.toContain('🌲');
  });
  it('every topic a personal tree can have is named, quick mode too', () => {
    for (const topic of ['friends', 'sweetheart', 'family', 'colleagues', 'classmates', 'sport', 'followers', 'students', 'neighbours', 'playful', 'quick', 'mixed', 'own']) expect(text('gift_received', { treeTopic: topic }), topic).toContain('\n🌲 Archa: ');
    expect(text('gift_received', { treeTopic: 'quick' })).toContain('🌲 Archa: Tezkor');
  });
  it('every language has the line', () => { for (const l of LANGS) expect(botText(l, 'treeTopic'), l).toContain('{topic}'); });
});
