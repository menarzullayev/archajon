// The time left to New Year in four parts (owner decision 2026-12-21): days, hours, minutes, seconds to 1 January 00:00 in a zone. No i18n here: the Mini App imports this file alone.
// days, hours, minutes, seconds, counted to 1 January 00:00 in the person's own time zone. Never negative.

export type Parts = { d: number; h: number; m: number; s: number };
const SEC = 1000;

/** The four parts from `nowMs` to `targetMs`, rounded down; zero once the moment has passed. */
export function countdownParts(targetMs: number, nowMs: number): Parts {
  const total = Math.max(0, Math.floor((targetMs - nowMs) / SEC));
  return { d: Math.floor(total / 86_400), h: Math.floor((total % 86_400) / 3600), m: Math.floor((total % 3600) / 60), s: total % 60 };
}

/** The next 1 January 00:00 in `tz` after `nowMs` (the year after the zone's current year). */
export function newYearMs(tz: string, nowMs: number): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: 'numeric' })
    .formatToParts(new Date(nowMs)).map((x) => [x.type, x.value])) as Record<string, string>;
  const year = Number(p['year']) + 1;
  const guess = Date.UTC(year, 0, 1);
  // the wall-clock reading of that instant in tz gives the zone's offset; the target is the instant whose wall clock is 1 Jan 00:00
  const w = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' })
    .formatToParts(new Date(guess)).map((x) => [x.type, x.value])) as Record<string, string>;
  const wall = Date.UTC(Number(w['year']), Number(w['month']) - 1, Number(w['day']), Number(w['hour']), Number(w['minute']), Number(w['second']));
  return guess - (wall - guess);
}

