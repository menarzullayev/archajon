import { DICTS, LANGS } from '@archajon/shared/i18n';
import { describe, expect, it } from 'vitest';
import { STORY_PLATFORMS } from './storyGuide.ts';

describe('story guide (idea 32)', () => {
  it('three apps, three steps each, and every step has a text in every language', () => {
    expect(STORY_PLATFORMS.map((p) => p.id)).toEqual(['instagram', 'whatsapp', 'tiktok']);
    for (const p of STORY_PLATFORMS) {
      expect(p.steps).toHaveLength(3);
      for (const lang of LANGS) for (const k of p.steps) expect(DICTS[lang][k], `${lang}.${k}`).toBeTruthy();
    }
  });
});
