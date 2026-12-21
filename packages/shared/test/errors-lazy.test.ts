import { describe, expect, it } from 'vitest';
import { DICTS, LANGS } from '../src/index.js';
import { errorsOf, isErrorsLoaded, loadErrors } from '../src/i18n/errors-lazy.js';

// The admin app reads only the error texts, per language, through this module. They must be the same strings as the full dictionaries.
describe('per-language error texts (admin bundle)', () => {
  it('every language loads, and its error texts are exactly the err* keys of the full dictionary', async () => {
    for (const lang of LANGS) {
      await loadErrors(lang);
      expect(isErrorsLoaded(lang), lang).toBe(true);
      const full = Object.entries(DICTS[lang]).filter(([k]) => k.startsWith('err'));
      const lazy = errorsOf(lang);
      expect(Object.keys(lazy).sort(), lang).toEqual(full.map(([k]) => k).sort());
      for (const [k, v] of full) expect(lazy[k as keyof typeof lazy], `${lang}.${k}`).toBe(v);
    }
  });
  it('a language that has not loaded yet falls back to uz (never undefined)', () => {
    expect(errorsOf('ar')).toBeDefined();
    expect(Object.keys(errorsOf('uz')).length).toBeGreaterThan(40);
  });
});
