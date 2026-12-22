// The time left to New Year, in four parts (owner decision, 2026-12-22, supersedes ARCHA.57 G3 for the displayed countdown):
// days, hours, minutes, seconds, counted to 1 January 00:00 in the person's own time zone. Never negative.
import { tn, type Lang } from './i18n/index.js';

export type Parts = { d: number; h: number; m: number; s: number };
const SEC = 1000;

/** The four parts from `nowMs` to `targetMs`, rounded down; zero once the moment has passed. */
export function countdownParts(targetMs: number, nowMs: number): Parts {
  const total = Math.max(0, Math.floor((targetMs - nowMs) / SEC));
  return { d: Math.floor(total / 86_400), h: Math.floor((total % 86_400) / 3600), m: Math.floor((total % 3600) / 60), s: total % 60 };
}

/** 1 January 00:00 of the New Year season that `nowMs` is in, in `tz` (December counts to next year; other months count to this year's, already passed). */
export function newYearMs(tz: string, nowMs: number): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: 'numeric' })
    .formatToParts(new Date(nowMs)).map((x) => [x.type, x.value])) as Record<string, string>;
  const year = Number(p['year']) + (Number(p['month']) === 12 ? 1 : 0);
  const guess = Date.UTC(year, 0, 1);
  // the wall-clock reading of that instant in tz gives the zone's offset; the target is the instant whose wall clock is 1 Jan 00:00
  const w = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' })
    .formatToParts(new Date(guess)).map((x) => [x.type, x.value])) as Record<string, string>;
  const wall = Date.UTC(Number(w['year']), Number(w['month']) - 1, Number(w['day']), Number(w['hour']), Number(w['minute']), Number(w['second']));
  return guess - (wall - guess);
}

/** "10 kun 7 soat 3 daqiqa 9 soniya" (each unit in the language, with its plural form where the language has one). */
export function countdownText(l: Lang, c: Parts): string {
  return [tn(l, 'cdDay', c.d), tn(l, 'cdHour', c.h), tn(l, 'cdMin', c.m), tn(l, 'cdSec', c.s)]
    .map((form, i) => form.replace('{n}', String([c.d, c.h, c.m, c.s][i]!))).join(' ');
}
