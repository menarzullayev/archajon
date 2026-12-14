import { describe, expect, it } from 'vitest';
import { DICTS, ERRORS, LEDGER_ERRORS, type ErrorCode } from '../src/index.js';
import { read, tsFiles } from './helpers.js';

interface Found { code: string; status: number | null; file: string }
const found: Found[] = [];
const scan = (files: string[], re: RegExp, pick: (m: RegExpExecArray) => [string, number | null]) => {
  for (const file of files) for (const m of read(file).matchAll(re)) { const [code, status] = pick(m as RegExpExecArray); found.push({ code, status, file }); }
};
const ledgerFiles = tsFiles('services/ledger/src');
const apiFiles = tsFiles('services/api/src');
// ledger: c.json({ error: 'X' ... }, 409) | { code: 404, json: { error: 'X' } } | { ok: false, code: 422, error: 'X' }
scan(ledgerFiles, /\{ error: '([A-Z][A-Z_]+)'[^}]*\}, (\d{3})\)/g, (m) => [m[1]!, Number(m[2])]);
scan(ledgerFiles, /code: (\d{3}), json: \{ error: '([A-Z][A-Z_]+)'/g, (m) => [m[2]!, Number(m[1])]);
scan(ledgerFiles, /code: (\d{3}), error: '([A-Z][A-Z_]+)'/g, (m) => [m[2]!, Number(m[1])]);
// api: new ApiError(409, 'X'), the lookup tables `X: [409, 'X']` and the database words `AJ_X: 404`
scan(apiFiles, /new ApiError\((\d{3}), '([A-Z][A-Z_]+)'\)/g, (m) => [m[2]!, Number(m[1])]);
// ternary: new ApiError(401, cond ? 'A' : 'B')
scan(apiFiles, /new ApiError\((\d{3}), [^?\n]*\? '([A-Z_]+)' : '([A-Z_]+)'\)/g, (m) => [m[2]!, Number(m[1])]);
scan(apiFiles, /new ApiError\((\d{3}), [^?\n]*\? '([A-Z_]+)' : '([A-Z_]+)'\)/g, (m) => [m[3]!, Number(m[1])]);
scan(apiFiles, /\b[A-Z_]+: \[(\d{3}), '([A-Z][A-Z_]+)'\]/g, (m) => [m[2]!, Number(m[1])]);
scan(['services/api/src/db-errors.ts'], /\bAJ_([A-Z_]+): (\d{3})/g, (m) => [m[1]!, Number(m[2])]);

describe('error codes: one list for ledger, API, database words and the bot', () => {
  it('the scan finds the codes it is supposed to (guards against a regex that silently matches nothing)', () => {
    const codes = new Set(found.map((f) => f.code));
    expect(codes.size).toBeGreaterThanOrEqual(55);
    for (const c of ['INSUFFICIENT_POINTS', 'REFUND_WINDOW_CLOSED', 'INVALID_INIT_DATA', 'NOT_FOUND', 'EXPORT_RATE_LIMIT', 'UNKNOWN_ITEM']) expect(codes.has(c), c).toBe(true);
  });
  it('every code the ledger and API routes can return is in ERRORS', () => {
    const missing = [...new Set(found.map((f) => f.code))].filter((c) => !(c in ERRORS));
    expect(missing).toEqual([]);
  });
  it('the HTTP status written at every return site equals the status in ERRORS', () => {
    const wrong = found.filter((f) => ERRORS[f.code as ErrorCode]?.status !== f.status).map((f) => `${f.code}: ${f.status} in ${f.file}, list says ${ERRORS[f.code as ErrorCode]?.status}`);
    expect(wrong).toEqual([]);
  });
  it('no stale entry: every ledger/api/db code in the list is returned somewhere', () => {
    const seen = new Set(found.map((f) => f.code));
    const stale = (Object.keys(ERRORS) as ErrorCode[]).filter((c) => !(ERRORS[c].from as readonly string[]).every((s) => s === 'bot') && !seen.has(c));
    expect(stale).toEqual([]);
  });
  it('LEDGER_ERRORS (the database AJ0xx codes) are all named in ERRORS', () => {
    for (const name of Object.keys(LEDGER_ERRORS)) expect(name in ERRORS, name).toBe(true);
    expect(new Set(Object.values(LEDGER_ERRORS)).size).toBe(Object.keys(LEDGER_ERRORS).length);
  });
  it('every code has an i18n key that exists and is non-empty in uz, ru and en', () => {
    for (const [code, info] of Object.entries(ERRORS)) for (const l of ['uz', 'ru', 'en'] as const) expect(DICTS[l][info.i18n]?.trim(), `${code}/${l}`).toBeTruthy();
  });
  it('bot codes have no HTTP status, every other code has a 4xx/5xx status', () => {
    for (const [code, info] of Object.entries(ERRORS)) {
      if ((info.from as readonly string[]).includes('bot')) expect(info.status, code).toBeNull();
      else expect(info.status! >= 400 && info.status! <= 599, code).toBe(true);
    }
  });
  it('codes are UPPER_SNAKE and never contain the AJ_ prefix', () => {
    for (const c of Object.keys(ERRORS)) expect(c).toMatch(/^[A-Z][A-Z_]+$/);
    expect(Object.keys(ERRORS).filter((c) => c.startsWith('AJ_'))).toEqual([]);
  });
});
