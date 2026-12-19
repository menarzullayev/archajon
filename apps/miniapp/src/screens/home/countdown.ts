// The New Year countdown of the first screen (owner decision 35, 2026-12-20): local device time zone.
// A pure function so the phases (normal, last hour, New Year day, next year) can be tested without a clock.

export type CountdownPhase = 'countdown' | 'final' | 'congrats';

export interface CountdownParts {
  phase: CountdownPhase;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  /** From Dec 31 23:00 local until midnight: the final minutes are shown larger. */
  final: boolean;
  /** On Jan 1 local (00:00..23:59): a greeting instead of a countdown. */
  congrats: boolean;
  /** `HH:MM:SS` normally, `MM:SS` in the final hour. */
  time: string;
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** The countdown to the next local 1 January 00:00. Jan 1 itself is the greeting day; Jan 2+ counts to the next year. */
export function countdownParts(now: Date): CountdownParts {
  const year = now.getFullYear();
  if (now.getMonth() === 0 && now.getDate() === 1) {
    return { phase: 'congrats', days: 0, hours: 0, minutes: 0, seconds: 0, final: false, congrats: true, time: '' };
  }
  const target = new Date(year + 1, 0, 1, 0, 0, 0, 0);
  const ms = Math.max(0, target.getTime() - now.getTime());
  const totalSeconds = Math.floor(ms / 1000);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor(totalSeconds / 3_600) % 24;
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const seconds = totalSeconds % 60;
  if (ms <= 3_600_000) {
    const totalMinutes = Math.floor(totalSeconds / 60);
    return { phase: 'final', days: 0, hours: 0, minutes: totalMinutes, seconds, final: true, congrats: false, time: `${pad(totalMinutes)}:${pad(seconds)}` };
  }
  return { phase: 'countdown', days, hours, minutes, seconds, final: false, congrats: false, time: `${pad(hours)}:${pad(minutes)}:${pad(seconds)}` };
}
