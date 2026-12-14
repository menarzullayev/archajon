/**
 * Five-field cron (minute hour day-of-month month day-of-week) with `*`, lists, ranges and steps, evaluated in an IANA time zone.
 * Day-of-month and day-of-week follow the classic rule: when both are restricted, either one matching is enough.
 * Day-of-week is 0-6 (Sunday = 0; 7 is accepted as Sunday). Names (MON, JAN) are not supported on purpose.
 */
export interface CronSpec { minute: Set<number>; hour: Set<number>; dom: Set<number>; month: Set<number>; dow: Set<number>; domAny: boolean; dowAny: boolean }

const RANGES: [string, number, number][] = [['minute', 0, 59], ['hour', 0, 23], ['day of month', 1, 31], ['month', 1, 12], ['day of week', 0, 7]];

function parseField(src: string, name: string, lo: number, hi: number): Set<number> {
  const out = new Set<number>();
  for (const part of src.split(',')) {
    const m = /^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/.exec(part);
    if (!m) throw new Error(`cron: bad ${name} field "${src}"`);
    const step = m[2] === undefined ? 1 : Number(m[2]);
    if (step < 1) throw new Error(`cron: step must be >= 1 in ${name}`);
    let from = lo, to = hi;
    if (m[1] !== '*') {
      const [a, b] = m[1]!.split('-');
      from = Number(a); to = b === undefined ? (m[2] === undefined ? from : hi) : Number(b);
    }
    if (from < lo || to > hi || from > to) throw new Error(`cron: ${name} out of range ${lo}-${hi} in "${src}"`);
    for (let v = from; v <= to; v += step) out.add(v);
  }
  return out;
}

export function parseCron(expr: string): CronSpec {
  const f = expr.trim().split(/\s+/);
  if (f.length !== 5) throw new Error('cron: exactly 5 fields expected');
  const sets = f.map((s, i) => parseField(s, RANGES[i]![0], RANGES[i]![1], RANGES[i]![2]));
  const dow = sets[4]!;
  if (dow.has(7)) { dow.delete(7); dow.add(0); }
  return { minute: sets[0]!, hour: sets[1]!, dom: sets[2]!, month: sets[3]!, dow, domAny: f[2] === '*', dowAny: f[4] === '*' };
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function localParts(ms: number, tz: string) {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', weekday: 'short' });
    formatters.set(tz, f);
  }
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(new Date(ms))) p[x.type] = x.value;
  const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday!);
  return { month: Number(p.month), day: Number(p.day), hour: Number(p.hour), minute: Number(p.minute), dow };
}

/** The first minute strictly after `after` that matches, in time zone `tz`. Throws if nothing matches within 8 years (e.g. 31 Feb). */
export function nextRun(expr: string | CronSpec, after: Date, tz = 'UTC'): Date {
  const c = typeof expr === 'string' ? parseCron(expr) : expr;
  let t = Math.floor(after.getTime() / 60_000) * 60_000 + 60_000;
  const limit = t + 8 * 366 * 86_400_000;
  while (t < limit) {
    const p = localParts(t, tz);
    const dayOk = c.domAny && c.dowAny ? true : c.domAny ? c.dow.has(p.dow) : c.dowAny ? c.dom.has(p.day) : c.dom.has(p.day) || c.dow.has(p.dow);
    if (!c.month.has(p.month) || !dayOk) { t += (24 * 60 - (p.hour * 60 + p.minute)) * 60_000; continue; }   // jump to the next local midnight
    if (!c.hour.has(p.hour)) { t += (60 - p.minute) * 60_000; continue; }                                    // jump to the next full hour
    if (!c.minute.has(p.minute)) { t += 60_000; continue; }
    return new Date(t);
  }
  throw new Error('cron: no matching time within 8 years');
}
