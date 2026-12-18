/** Date and time helpers shared by the bot and the API: one default zone, one way to print a date in a person's zone. */
export const DEFAULT_ZONE = 'Asia/Tashkent';
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/** `z` if it is a real IANA zone, else the default one (a bad stored zone must never throw). */
export const safeZone = (z: string | null | undefined): string => { try { new Intl.DateTimeFormat('en', { timeZone: z || DEFAULT_ZONE }); return z || DEFAULT_ZONE; } catch { return DEFAULT_ZONE; } };

/** 2027-12-31 in the person's zone. */
export function dateIn(iso: string | Date, zone: string | null | undefined): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: safeZone(zone), year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}
/** 17.12 00:00 in the person's zone: when a daily limit resets. */
export function whenIn(iso: string | Date, zone: string | null | undefined): string {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: safeZone(zone), day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso));
  const g = (k: string) => p.find((x) => x.type === k)!.value;
  return `${g('day')}.${g('month')} ${g('hour')}:${g('minute')}`;
}
/** Whole days and hours left until `iso` (never negative). */
export function countdown(iso: string, now: Date): { d: number; h: number } {
  const ms = Math.max(0, new Date(iso).getTime() - now.getTime());
  return { d: Math.floor(ms / DAY_MS), h: Math.floor((ms % DAY_MS) / HOUR_MS) };
}
