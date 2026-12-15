import { describe, expect, it } from 'vitest';
import { ADMIN_DICTS, ADMIN_LANGS } from './dict.ts';
import { fill, toAdminLang } from './index.tsx';
import { errorKey } from '../api/errors.ts';
import { DICTS } from '@archajon/shared/i18n';

describe('admin i18n', () => {
  it('every language has every key, filled, with the same {placeholders}', () => {
    const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
    for (const k of Object.keys(ADMIN_DICTS.uz) as (keyof typeof ADMIN_DICTS.uz)[]) {
      for (const l of ADMIN_LANGS) {
        expect(ADMIN_DICTS[l][k], `${l}.${k}`).toBeTruthy();
        expect(ph(ADMIN_DICTS[l][k]), `${l}.${k}`).toBe(ph(ADMIN_DICTS.uz[k]));
      }
    }
    expect(Object.keys(ADMIN_DICTS.ru).length).toBe(Object.keys(ADMIN_DICTS.uz).length);
  });
  it('picks uz by default and fills placeholders, keeping a missing one visible', () => {
    expect(toAdminLang('de')).toBe('uz');
    expect(toAdminLang('ru-RU')).toBe('ru');
    expect(toAdminLang('kk')).toBe('kk');   // every product language is selectable; kk/tg show the Russian staff text
    expect(toAdminLang('tr-TR')).toBe('tr');
    expect(toAdminLang('ar-EG')).toBe('ar');
    expect(fill('{n} x {m}', { n: 1 })).toBe('1 x {m}');
  });
  it('maps every admin error code to a shared message in uz, ru and en', () => {
    for (const code of ['FORBIDDEN', 'CONFIRM_INVALID', 'REASON_REQUIRED', 'LIMIT_REACHED', 'TARGET_IS_STAFF', 'UNKNOWN_ACTION', 'RATE_LIMITED', 'NOT_CONFIGURED', 'PAYMENT_UNAVAILABLE', 'NETWORK', 'SOMETHING_NEW']) {
      const k = errorKey(code);
      for (const l of ['uz', 'ru', 'en'] as const) expect(DICTS[l][k], `${l} ${code}`).toBeTruthy();
    }
    expect(errorKey('SOMETHING_NEW')).toBe('errInternal');
    expect(errorKey('CONFIRM_INVALID')).toBe('errExpired');
  });
});
