// Owner decision 47: grouped error summaries, one per service per 15 minutes, no personal data.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DIGEST_FIRST_DELAY_MS, DIGEST_WINDOW_MS, cleanLabel, createErrorDigest, errorKind, flushErrorDigest, initErrorDigest, installFatalHandlers, record, recordError, resetErrorDigests,
} from '../src/error-digest.js';

/** A clock and a timer queue the test moves by hand. */
function harness(send: (t: string) => unknown = () => {}) {
  let t = Date.UTC(2026, 11, 20, 10, 0, 0);
  const timers: { at: number; fn: () => void; live: boolean }[] = [];
  const sent: string[] = [];
  const logs: string[] = [];
  const o = {
    now: () => t,
    schedule: (fn: () => void, ms: number) => { const h = { at: t + ms, fn, live: true }; timers.push(h); return () => { h.live = false; }; },
    send: async (text: string) => { sent.push(text); return send(text); },
    log: (m: string) => logs.push(m),
  };
  const advance = async (ms: number) => {
    const to = t + ms;
    for (;;) {
      const next = timers.filter((x) => x.live && x.at <= to).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      next.live = false; t = next.at; next.fn(); await Promise.resolve(); await Promise.resolve();
    }
    t = to;
  };
  return { o, sent, logs, advance, live: () => timers.filter((x) => x.live).length };
}

afterEach(() => resetErrorDigests());

describe('error digest', () => {
  it('groups by kind and place and prints the top 5, most frequent first', async () => {
    const h = harness();
    const d = createErrorDigest('api', h.o);
    const burst: [string, string, number][] = [['TypeError', 'GET /v1/trees/:id', 7], ['PostgresError/23505', 'POST /v1/me', 4], ['ApiError/LEDGER_UNAVAILABLE', 'POST /v1/spend', 3], ['RangeError', 'GET /a', 2], ['SyntaxError', 'GET /b', 2], ['Error', 'GET /c', 1], ['Error', 'GET /d', 1]];
    for (const [k, w, n] of burst) for (let i = 0; i < n; i++) d.record(k, w);
    expect(d.pending()).toBe(20);
    await h.advance(DIGEST_FIRST_DELAY_MS);
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]).toBe([
      '⚠️ Xatolar (api): 20 ta, 1 daqiqada',
      '2026-12-20 10:00-10:01 UTC',
      '1. TypeError @ GET /v1/trees/:id × 7',
      '2. PostgresError/23505 @ POST /v1/me × 4',
      '3. ApiError/LEDGER_UNAVAILABLE @ POST /v1/spend × 3',
      '4. RangeError @ GET /a × 2',
      '5. SyntaxError @ GET /b × 2',
      '+2 yana tur (2 ta xato)',
    ].join('\n'));
    expect(d.pending()).toBe(0);
  });

  it('the first error after a quiet period goes out within 1 minute; nothing is sent when there were no errors', async () => {
    const h = harness();
    const d = createErrorDigest('worker', h.o);
    await h.advance(3 * DIGEST_WINDOW_MS);
    expect(h.sent).toEqual([]);
    expect(h.live()).toBe(0);
    d.record('Error', 'job:card');
    await h.advance(DIGEST_FIRST_DELAY_MS - 1);
    expect(h.sent).toHaveLength(0);
    await h.advance(1);
    expect(h.sent).toHaveLength(1);
    expect(DIGEST_FIRST_DELAY_MS).toBeLessThanOrEqual(60_000);
    await d.flush();   // empty: still nothing
    expect(h.sent).toHaveLength(1);
  });

  it('at most one summary per 15 minutes: later errors are held and grouped, then sent when the window ends', async () => {
    const h = harness();
    const d = createErrorDigest('api', h.o);
    d.record('Error', 'GET /x');
    await h.advance(DIGEST_FIRST_DELAY_MS);   // sent at +1 min
    expect(h.sent).toHaveLength(1);
    for (let i = 0; i < 30; i++) { d.record('Error', 'GET /x'); await h.advance(20_000); }   // 10 more minutes of errors
    expect(h.sent).toHaveLength(1);
    await h.advance(DIGEST_WINDOW_MS - 10 * 60_000 - 1);   // up to 1 ms before 15 minutes after the first summary (sent at +1 min, now at +11 min)
    expect(h.sent).toHaveLength(1);
    await h.advance(1);
    expect(h.sent).toHaveLength(2);
    expect(h.sent[1]).toContain('Xatolar (api): 30 ta,');
    expect(h.sent[1]).toContain('1. Error @ GET /x × 30');
    // quiet for 15 minutes after that send: the next error is fast again
    await h.advance(DIGEST_WINDOW_MS);
    d.record('Error', 'GET /y');
    await h.advance(DIGEST_FIRST_DELAY_MS);
    expect(h.sent).toHaveLength(3);
  });

  it('services are independent: each has its own window', async () => {
    const a = harness(); const b = harness();
    const da = initErrorDigest('api', a.o); const db = initErrorDigest('bot', b.o);
    record('api', 'Error', 'GET /x'); record('bot', 'Error', 'update:message');
    await a.advance(DIGEST_FIRST_DELAY_MS); await b.advance(DIGEST_FIRST_DELAY_MS);
    expect([a.sent.length, b.sent.length]).toEqual([1, 1]);
    expect(a.sent[0]).toContain('Xatolar (api)');
    expect(b.sent[0]).toContain('Xatolar (bot)');
    expect([da.pending(), db.pending()]).toEqual([0, 0]);
  });

  it('a failing send never throws, is logged by class name only, and is not retried within the window', async () => {
    const h = harness(() => { throw Object.assign(new Error('connect ECONNREFUSED https://api.telegram.org/bot123456:SECRET-TOKEN-VALUE/sendMessage'), { name: 'FetchError' }); });
    const d = createErrorDigest('ledger', h.o);
    d.record('Error', 'POST /v1/x');
    await h.advance(DIGEST_FIRST_DELAY_MS);
    expect(h.sent).toHaveLength(1);
    expect(h.logs).toEqual(['error digest for ledger not delivered: FetchError']);
    expect(h.logs.join('')).not.toMatch(/SECRET|123456|telegram/);
    d.record('Error', 'POST /v1/x');
    await h.advance(DIGEST_WINDOW_MS - DIGEST_FIRST_DELAY_MS - 1);
    expect(h.sent).toHaveLength(1);   // held until the window ends, not retried at once
  });

  it('record never throws, even when the clock or the scheduler does', () => {
    const d = createErrorDigest('api', { send: () => {}, now: () => { throw new Error('clock'); } });
    expect(() => d.record('Error', 'x')).not.toThrow();
    const d2 = createErrorDigest('api', { send: () => {}, schedule: () => { throw new Error('timer'); } });
    expect(() => d2.record('Error', 'x')).not.toThrow();
    expect(() => record('not-started', 'Error', 'x')).not.toThrow();
    expect(() => recordError('not-started', null, 'x')).not.toThrow();
  });

  it('keeps memory flat in an error storm: distinct keys are capped and the rest counted as "other"', async () => {
    const h = harness();
    const d = createErrorDigest('api', h.o);
    for (let i = 0; i < 1000; i++) d.record('Error', `GET /r${i}`);
    expect(d.pending()).toBe(1000);
    await h.advance(DIGEST_FIRST_DELAY_MS);
    expect(h.sent[0]).toContain('Xatolar (api): 1000 ta,');
    expect(h.sent[0]).toMatch(/\+\d+ yana tur \(/);
    expect(h.sent[0]!.length).toBeLessThan(900);
  });
});

describe('no personal data in the text', () => {
  const TOKEN = '123456789:AAH-SECRET-token_VALUE-xyz0123456789';
  const message = `bad request for user Ali Valiyev (id 5550001112) token ${TOKEN} https://x.test/cb?initData=query_id%3DAAF&hash=deadbeef0123456789abcdef0123456789abcdef`;

  it('an error whose message holds a token, a name and an initData URL leaves none of it in the summary', async () => {
    const h = harness();
    initErrorDigest('api', h.o);
    class Boom extends Error { override name = 'BoomError'; }
    recordError('api', new Boom(message), 'POST /v1/auth');
    recordError('api', Object.assign(new Error(message), { code: '23505' }), 'GET /v1/trees/:id');
    recordError('api', message, 'x');   // thrown strings and objects are never read either
    recordError('api', { message, name: message }, 'x');
    await h.advance(DIGEST_FIRST_DELAY_MS);
    const text = h.sent.join('\n');
    expect(text).toContain('BoomError @ POST /v1/auth × 1');
    expect(text).toContain('Error/23505 @ GET /v1/trees/:id × 1');
    for (const secret of ['SECRET', '123456789', 'AAH-', 'Ali', 'Valiyev', '5550001112', 'initData', 'query_id', 'hash', 'deadbeef', 'x.test', 'bad request']) expect(text, secret).not.toContain(secret);
  });

  it('even a careless caller cannot put ids or tokens into the text through "where" or "kind"', () => {
    expect(cleanLabel(`/v1/trees/${TOKEN}/quiz`)).not.toMatch(/SECRET|123456789|AAH/);
    expect(cleanLabel('/v1/users/5550001112/card')).toBe('/v1/users/:n/card');
    expect(cleanLabel('/v1/trees/0b9a6a1e-6c0f-4a53-9d0e-0123456789ab')).toBe('/v1/trees/:id');
    expect(cleanLabel('/x?initData=a b&hash=1')).toBe('/x?initData?a b?hash?1');
    expect(cleanLabel('/x/' + 'a'.repeat(40))).toBe('/x/:t');
    expect(cleanLabel('Ali\nValiyev <b>')).toBe('Ali?Valiyev ?b?');
    expect(cleanLabel('y'.repeat(500)).length).toBeLessThanOrEqual(60);
    expect(cleanLabel('')).toBe('unknown');
    expect(cleanLabel(undefined)).toBe('unknown');
  });

  it('errorKind reads the class name and a short code, never the message', () => {
    expect(errorKind(new TypeError(message))).toBe('TypeError');
    expect(errorKind(Object.assign(new Error(message), { code: 'ECONNRESET' }))).toBe('Error/ECONNRESET');
    expect(errorKind(Object.assign(new Error('x'), { code: message }))).toBe('Error');   // a code that is not code-shaped is dropped
    class ApiLike extends Error { code = 'LEDGER_UNAVAILABLE'; }   // does not set `name`: the class is read from the constructor
    expect(errorKind(new ApiLike(message))).toBe('ApiLike/LEDGER_UNAVAILABLE');
    expect(errorKind({ message, name: message })).toBe('Error');   // a name that is a sentence is not a class name
    expect(errorKind('a thrown string')).toBe('NonError');
    expect(errorKind(null)).toBe('NonError');
  });
});

describe('fatal handlers', () => {
  afterEach(() => { vi.restoreAllMocks(); });
  it('record, flush and then exit(1) like Node does by default', async () => {
    // the fatal handler prints the class name with console.error; the test calls it on purpose, so the print is captured and asserted, not left on the output
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const h = harness();
    initErrorDigest('worker', h.o);
    const handlers: Record<string, (e: unknown) => void> = {};
    const exits: (number | undefined)[] = [];
    installFatalHandlers('worker', { on: (ev, fn) => { handlers[ev] = fn; }, exit: (c) => { exits.push(c); } }, 50);
    expect(Object.keys(handlers).sort()).toEqual(['uncaughtException', 'unhandledRejection']);
    handlers['unhandledRejection']!(Object.assign(new Error(`oops ${'123456789:AAH-SECRET-token_VALUE'}`), { name: 'RejectedError' }));
    handlers['uncaughtException']!(new Error('second'));
    await new Promise((r) => setTimeout(r, 20));
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]).toContain('RejectedError @ unhandledRejection × 1');
    expect(h.sent[0]).not.toContain('SECRET');
    expect(exits).toEqual([1]);
    expect(logged).toHaveBeenCalledWith('unhandledRejection:', 'RejectedError');
    expect(logged).toHaveBeenCalledWith('uncaughtException:', 'Error');
    await flushErrorDigest('worker');
  });
});
