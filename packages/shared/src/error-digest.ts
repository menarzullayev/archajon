/**
 * Owner decision 47: unexpected errors and 5xx of the API, bot, worker and ledger reach the owner in Telegram as ONE grouped summary
 * per service, at most once per 15 minutes, through the alert path each service already has.
 *
 * The aggregator is in-process, holds counts only and never throws or waits: `record` is safe to call from an error handler.
 * The text carries service, window, a total and the top 5 "kind @ where × count" lines. It is built ONLY from an error class name / code
 * and a route pattern or handler name: never from an error message (drivers and fetch embed user data, query values and token URLs in them).
 * Not exported from the package barrel on purpose: it is for services (it touches `process`), not for the Mini App bundle.
 */

export const DIGEST_WINDOW_MS = 15 * 60_000;
/** the first error after a quiet period waits this long (so a burst lands in one message), then goes out */
export const DIGEST_FIRST_DELAY_MS = 60_000;
export const DIGEST_TOP = 5;
/** distinct "kind @ where" lines kept per window; the rest are counted under one "other" line so memory stays flat in an error storm */
const MAX_KEYS = 200;
const OTHER = 'other @ other';
const LABEL_MAX = 60;

const TELEGRAM_TOKEN = /\d{5,}:[A-Za-z0-9_-]{8,}/g;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/**
 * Makes a label safe to print even when a caller passes more than it should: ids, tokens and long opaque runs become placeholders,
 * anything outside a plain route/handler alphabet becomes "?", the length is capped.
 */
export function cleanLabel(s: unknown): string {
  const raw = typeof s === 'string' ? s : '';
  const out = raw
    .replace(TELEGRAM_TOKEN, ':tok')
    .replace(UUID, ':id')
    .replace(/\d{6,}/g, ':n')
    .replace(/[A-Za-z0-9_-]{24,}/g, ':t')
    .replace(/[^A-Za-z0-9_/:.*@\-[\]{}() ]/g, '?')
    .trim()
    .slice(0, LABEL_MAX);
  return out || 'unknown';
}

/** Class name plus a short error code (SQLSTATE, ApiError code, errno name) when there is one: "PostgresError/23505". Never the message. */
export function errorKind(err: unknown): string {
  if (typeof err !== 'object' || err === null) return 'NonError';
  const code = (err as { code?: unknown }).code;
  // the class name (ApiError does not set `name`, so the constructor is asked first); a class name, never a sentence
  const classLike = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z][A-Za-z0-9_$]{0,40}$/.test(v);
  const ctor = (err as { constructor?: { name?: unknown } }).constructor?.name;
  const name = (err as { name?: unknown }).name;
  const n = classLike(name) && name !== 'Error' ? name : classLike(ctor) && ctor !== 'Object' ? ctor : 'Error';
  const c = (typeof code === 'string' || typeof code === 'number') && /^[A-Za-z0-9_.-]{1,30}$/.test(String(code)) ? `/${String(code)}` : '';
  return cleanLabel(n + c);
}

export type DigestSend = (text: string) => Promise<unknown> | unknown;
export interface DigestOptions {
  /** the service's existing owner-alert path; its failure is swallowed */
  send: DigestSend;
  now?: () => number;
  windowMs?: number;
  firstDelayMs?: number;
  /** returns a cancel function; the default is setTimeout (unref'd, so it never keeps a process alive) */
  schedule?: (fn: () => void, ms: number) => () => void;
  log?: (message: string) => void;
}
export interface ErrorDigest {
  record(kind: string, where: string): void;
  /** sends what is pending now (shutdown, tests); the 15-minute rule is the timer's, not this method's */
  flush(): Promise<void>;
  /** errors waiting for the next summary */
  pending(): number;
  stop(): void;
}

const defaultSchedule = (fn: () => void, ms: number) => {
  const t = setTimeout(fn, ms) as unknown as { unref?: () => void };
  t.unref?.();
  return () => clearTimeout(t as unknown as Parameters<typeof clearTimeout>[0]);
};
const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16);

/** The summary text. `counts` keys are already "kind @ where". */
export function formatDigest(service: string, counts: ReadonlyMap<string, number>, total: number, fromMs: number, toMs: number): string {
  const lines = [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const top = lines.slice(0, DIGEST_TOP);
  const rest = lines.slice(DIGEST_TOP);
  const minutes = Math.max(1, Math.round((toMs - fromMs) / 60_000));
  const day = new Date(toMs).toISOString().slice(0, 10);
  const out = [
    `Errors in ${cleanLabel(service)}: ${total} in ${minutes} min`,
    `${day} ${hhmm(fromMs)}-${hhmm(toMs)} UTC`,
    ...top.map(([k, n], i) => `${i + 1}. ${k} × ${n}`),
  ];
  if (rest.length) out.push(`+${rest.length} more kind${rest.length === 1 ? '' : 's'} (${rest.reduce((s, [, n]) => s + n, 0)} errors)`);
  return out.join('\n');
}

export function createErrorDigest(service: string, o: DigestOptions): ErrorDigest {
  const now = o.now ?? Date.now;
  const windowMs = o.windowMs ?? DIGEST_WINDOW_MS;
  const firstDelayMs = o.firstDelayMs ?? DIGEST_FIRST_DELAY_MS;
  const schedule = o.schedule ?? defaultSchedule;
  const log = o.log ?? ((m: string) => console.error(m));
  let counts = new Map<string, number>();
  let total = 0;
  let firstAt = 0;
  let lastSentAt: number | null = null;
  let cancel: (() => void) | null = null;

  async function flush(): Promise<void> {
    cancel?.(); cancel = null;
    if (total === 0) return;   // nothing happened: nothing is sent
    const text = formatDigest(service, counts, total, firstAt, now());
    counts = new Map(); total = 0;
    lastSentAt = now();   // set even when the send fails: one attempt per window, no retry storm
    try { await o.send(text); }
    catch (e) { try { log(`error digest for ${cleanLabel(service)} not delivered: ${errorKind(e)}`); } catch { /* nothing more to do */ } }
  }

  return {
    record(kind, where) {
      try {
        const t = now();
        const key = `${cleanLabel(kind)} @ ${cleanLabel(where)}`;
        if (total === 0) firstAt = t;
        total++;
        const k = counts.has(key) || counts.size < MAX_KEYS ? key : OTHER;
        counts.set(k, (counts.get(k) ?? 0) + 1);
        if (!cancel) {
          const quiet = lastSentAt === null || t - lastSentAt >= windowMs;
          const delay = quiet ? firstDelayMs : Math.max(0, lastSentAt! + windowMs - t);
          cancel = schedule(() => { cancel = null; void flush(); }, delay);
        }
      } catch { /* an error report must never become an error */ }
    },
    flush,
    pending: () => total,
    stop() { cancel?.(); cancel = null; },
  };
}

// ---- one digest per service, so an error handler anywhere in the service needs only the service name ----
const registry = new Map<string, ErrorDigest>();

/** Switches the digest on for a service (called once in its main entry, with that service's alert path). */
export function initErrorDigest(service: string, o: DigestOptions): ErrorDigest {
  registry.get(service)?.stop();
  const d = createErrorDigest(service, o);
  registry.set(service, d);
  return d;
}
/** `record(service, kind, where)`: where = route pattern or handler name, never message text. A no-op until the service called initErrorDigest (tests, scripts). */
export function record(service: string, kind: string, where: string): void {
  registry.get(service)?.record(kind, where);
}
/** Same, taking the error itself: only its class name and code are read, never its message. */
export function recordError(service: string, err: unknown, where: string): void {
  try { record(service, errorKind(err), where); } catch { /* see record */ }
}
export async function flushErrorDigest(service: string): Promise<void> { await registry.get(service)?.flush(); }
export function resetErrorDigests(): void { for (const d of registry.values()) d.stop(); registry.clear(); }

/** The slice of `process` used below (so this file needs no Node types of its own). */
export interface ProcessLike { on(event: string, fn: (e: unknown) => void): unknown; exit(code?: number): never | void }
/**
 * Unhandled rejections and uncaught exceptions: recorded, flushed (at most `waitMs`), then the process exits with 1 exactly as Node does by default
 * (installing a listener alone would have made the process carry on). Only the class name is printed here.
 */
export function installFatalHandlers(service: string, proc: ProcessLike = process as unknown as ProcessLike, waitMs = 3000): void {
  let dying = false;
  const fatal = (where: string) => (e: unknown) => {
    try { console.error(`${where}:`, errorKind(e)); } catch { /* ignore */ }
    recordError(service, e, where);
    if (dying) return;
    dying = true;
    const done = () => { proc.exit(1); };
    void Promise.race([flushErrorDigest(service), new Promise((r) => setTimeout(r, waitMs))]).then(done, done);
  };
  proc.on('unhandledRejection', fatal('unhandledRejection'));
  proc.on('uncaughtException', fatal('uncaughtException'));
}
