// The New Year countdown of the first screen (owner decision 2026-12-21, supersedes decision 35): days, hours, minutes and seconds
// to 1 January 00:00 in the person's SAVED time zone (not the device's). The arithmetic is the shared helper the bot uses.
// A pure function so the phases (normal, last hour, New Year day, next year) can be tested without a clock.
import { countdownParts as partsTo, newYearMs } from '@archajon/shared/countdown-math';
import { safeZone } from '@archajon/shared/time';

export type CountdownPhase = 'countdown' | 'final' | 'congrats';

export interface CountdownParts {
  phase: CountdownPhase;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  /** From the last hour before midnight: the final minutes are shown larger. */
  final: boolean;
  /** On 1 January in the person's zone (00:00..23:59): a greeting instead of a countdown. */
  congrats: boolean;
  /** `HH:MM:SS` normally, `MM:SS` in the final hour. */
  time: string;
}

const pad = (n: number): string => String(n).padStart(2, '0');
const HOUR_MS = 3_600_000;

/** The 1 January of the person's zone (`zone` null or bad -> Tashkent) as day and month in that zone. */
function zoneDate(now: number, zone: string): { month: number; day: number } {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, month: 'numeric', day: 'numeric' })
    .formatToParts(new Date(now)).map((x) => [x.type, x.value])) as Record<string, string>;
  return { month: Number(p['month']), day: Number(p['day']) };
}

/** The countdown to the next 1 January 00:00 of `zone`. Jan 1 itself is the greeting day; Jan 2+ counts to the next year. */
export function countdownParts(now: Date, zone?: string | null): CountdownParts {
  const z = safeZone(zone ?? null);
  const at = now.getTime();
  const { month, day } = zoneDate(at, z);
  if (month === 1 && day === 1) {
    return { phase: 'congrats', days: 0, hours: 0, minutes: 0, seconds: 0, final: false, congrats: true, time: '' };
  }
  const c = partsTo(newYearMs(z, at), at);
  const totalSeconds = Math.floor((newYearMs(z, at) - at) / 1000);
  if (totalSeconds <= HOUR_MS / 1000) {
    const totalMinutes = Math.floor(totalSeconds / 60);
    return { phase: 'final', days: 0, hours: 0, minutes: totalMinutes, seconds: totalSeconds % 60, final: true, congrats: false, time: `${pad(totalMinutes)}:${pad(totalSeconds % 60)}` };
  }
  return { phase: 'countdown', days: c.d, hours: c.h, minutes: c.m, seconds: c.s, final: false, congrats: false, time: `${pad(c.h)}:${pad(c.m)}:${pad(c.s)}` };
}
