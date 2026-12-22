import { tn, type Lang } from './i18n/index.js';
import type { Parts } from './countdown-math.js';

/** "10 kun 7 soat 3 daqiqa 9 soniya" (each unit in the language, with its plural form where the language has one). */
export function countdownText(l: Lang, c: Parts): string {
  return [tn(l, 'cdDay', c.d), tn(l, 'cdHour', c.h), tn(l, 'cdMin', c.m), tn(l, 'cdSec', c.s)]
    .map((form, i) => form.replace('{n}', String([c.d, c.h, c.m, c.s][i]!))).join(' ');
}
