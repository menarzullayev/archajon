import { describe, expect, it } from 'vitest';
import { countdownParts } from './countdown.ts';

describe('New Year countdown in the device time zone', () => {
  it('normal day: whole days and HH:MM:SS left', () => {
    const p = countdownParts(new Date(2026, 11, 20, 12, 0, 0));
    expect(p).toMatchObject({ phase: 'countdown', days: 11, hours: 12, minutes: 0, seconds: 0, final: false, congrats: false, time: '12:00:00' });
  });
  it('last hour: from Dec 31 23:00 local the final minutes are flagged', () => {
    expect(countdownParts(new Date(2026, 11, 31, 22, 59, 59)).phase).toBe('countdown');
    expect(countdownParts(new Date(2026, 11, 31, 23, 0, 0))).toMatchObject({ phase: 'final', final: true, days: 0, hours: 0, minutes: 60, seconds: 0, time: '60:00' });
    expect(countdownParts(new Date(2026, 11, 31, 23, 45, 30))).toMatchObject({ phase: 'final', final: true, minutes: 14, seconds: 30, time: '14:30' });
  });
  it('after midnight on Jan 1 it congratulates all day long', () => {
    expect(countdownParts(new Date(2027, 0, 1, 0, 0, 0))).toMatchObject({ phase: 'congrats', congrats: true, final: false });
    expect(countdownParts(new Date(2027, 0, 1, 12, 0, 0)).phase).toBe('congrats');
    expect(countdownParts(new Date(2027, 0, 1, 23, 59, 59)).phase).toBe('congrats');
  });
  it('Jan 2+ counts down to the next year', () => {
    const p = countdownParts(new Date(2027, 0, 2, 0, 0, 0));
    expect(p).toMatchObject({ phase: 'countdown', days: 364, hours: 0, minutes: 0, seconds: 0, final: false, congrats: false });
  });
});
