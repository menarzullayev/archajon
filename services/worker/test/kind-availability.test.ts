// Decision 94: the worker reports which AI kinds it can serve, from its own keys. A kind without its key is not available.
import { describe, expect, it } from 'vitest';
import { availability } from '../src/kind-availability.js';

describe('availability: which AI kinds the worker can serve', () => {
  it('no provider key at all: only the greeting video (rendered here, no key) is available', () => {
    expect(availability({ LLM_PROVIDER: 'anthropic' })).toEqual({ poem: false, ai_image: false, ai_video: false, greeting_video: true });
  });

  it('the production setting (anthropic key only): the poem works, the picture and the video clip are coming soon', () => {
    expect(availability({ LLM_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'sk-ant-test' })).toEqual({ poem: true, ai_image: false, ai_video: false, greeting_video: true });
  });

  it('the poem follows the language model of LLM_PROVIDER: its own key is what counts', () => {
    expect(availability({ LLM_PROVIDER: 'gemini', ANTHROPIC_API_KEY: 'x' }).poem).toBe(false);
    expect(availability({ LLM_PROVIDER: 'gemini', GEMINI_API_KEY: 'g' }).poem).toBe(true);
    expect(availability({ LLM_PROVIDER: 'openai', OPENAI_API_KEY: 'o' }).poem).toBe(true);
  });

  it('a key added later turns its kind on (the same function, no code change)', () => {
    expect(availability({ LLM_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'k' }).ai_image).toBe(false);
    expect(availability({ LLM_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'k', OPENAI_API_KEY: 'o' }).ai_image).toBe(true);
    expect(availability({ LLM_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'k', GEMINI_API_KEY: 'g' }).ai_video).toBe(true);
  });
});
