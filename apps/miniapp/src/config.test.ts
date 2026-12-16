// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

describe('ARCHA.57 G8: share to story', () => {
  it('without VITE_STORY_MEDIA_URL the story picture is our own public/story.png under the Mini App base, so the button is not hidden', async () => {
    const { STORY_MEDIA_URL } = await import('./config.ts');
    expect(STORY_MEDIA_URL).toBe(`${location.origin}${import.meta.env.BASE_URL}story.png`);
  });
  it('the picture exists and is a small PNG', () => {
    const f = join(import.meta.dirname, '../public/story.png');
    expect(existsSync(f)).toBe(true);
    expect(statSync(f).size).toBeLessThan(300_000);
  });
});
