// ARCHA.61: the two adapters of the card flow: the HMAC calls to the API and the Telegram media calls.
import { describe, expect, it } from 'vitest';
import { GrammyError } from 'grammy';
import { grammyCardTelegram, grammyTelegram, httpCardApi, httpLedger } from '../src/http-ports.js';
import { signInternal } from '../src/hmac.js';
import { BlockedError } from '../src/ports.js';
import { HMAC_KEY } from './helpers.js';

type Call = { url: string; method: string; body: string; headers: Record<string, string> };
function fake(answer: (c: Call) => { status?: number; json?: unknown; bytes?: Uint8Array }) {
  const calls: Call[] = [];
  const f = (async (url: string, init: RequestInit = {}) => {
    const c = { url, method: init.method ?? 'GET', body: String(init.body ?? ''), headers: Object.fromEntries(Object.entries((init.headers ?? {}) as Record<string, string>)) };
    calls.push(c);
    const a = answer(c);
    return new Response((a.bytes as unknown as BodyInit | undefined) ?? JSON.stringify(a.json ?? {}), { status: a.status ?? 200 });
  }) as unknown as typeof fetch;
  return { f, calls };
}
const API = 'http://api.test';
const look = { name: 'Aziza', recipientKind: 'mother' as const, language: 'uz', design: 'classic' as const, style: 'script' as const, wish: 'Salom', mark: true, signature: null };

describe('httpCardApi', () => {
  it('state: a signed GET, parsed; a malformed or failed answer throws', async () => {
    const { f, calls } = fake(() => ({ json: { pro: true, designs: ['gold'], videoFree: false } }));
    expect(await httpCardApi(API, HMAC_KEY, f).state(7)).toEqual({ pro: true, designs: ['gold'], videoFree: false });
    expect(calls[0]).toMatchObject({ url: `${API}/internal/users/7/card`, method: 'GET' });
    const ts = calls[0]!.headers['x-internal-timestamp']!;
    expect(calls[0]!.headers['x-internal-signature']).toBe(signInternal(HMAC_KEY, ts, ''));
    await expect(httpCardApi(API, HMAC_KEY, fake(() => ({ json: { pro: 'yes' } })).f).state(7)).rejects.toThrow();
    await expect(httpCardApi(API, HMAC_KEY, fake(() => ({ status: 502 })).f).state(7)).rejects.toThrow(/HTTP 502/);
  });
  it('unlock: the link and price on success, OWNED on 409, UNAVAILABLE on anything else', async () => {
    const ok = fake(() => ({ json: { link: 'https://t.me/$x', stars: 15 } }));
    expect(await httpCardApi(API, HMAC_KEY, ok.f).unlock(7, 'gold', 'ru')).toEqual({ ok: true, link: 'https://t.me/$x', stars: 15 });
    expect(JSON.parse(ok.calls[0]!.body)).toEqual({ design: 'gold', lang: 'ru' });
    expect(ok.calls[0]!.url).toBe(`${API}/internal/users/7/card/unlock`);
    expect(await httpCardApi(API, HMAC_KEY, fake(() => ({ status: 409, json: { error: 'ALREADY_OWNED' } })).f).unlock(7, 'gold', 'ru')).toEqual({ ok: false, error: 'OWNED' });
    for (const status of [404, 502, 500]) expect(await httpCardApi(API, HMAC_KEY, fake(() => ({ status })).f).unlock(7, 'gold', 'ru')).toEqual({ ok: false, error: 'UNAVAILABLE' });
    expect(await httpCardApi(API, HMAC_KEY, fake(() => ({ json: {} })).f).unlock(7, 'gold', 'ru')).toEqual({ ok: false, error: 'UNAVAILABLE' });   // 200 without a link is not an invoice
  });
  it('packInvoice: posts the pack and language to /pack-invoice; a link and Stars are an invoice, anything else is unavailable', async () => {
    const ok = fake(() => ({ json: { link: 'https://t.me/$p', stars: 8 } }));
    expect(await httpCardApi(API, HMAC_KEY, ok.f).packInvoice(7, 'video', 'ru')).toEqual({ ok: true, link: 'https://t.me/$p', stars: 8 });
    expect(ok.calls[0]!.url).toBe(`${API}/internal/users/7/card/pack-invoice`);
    expect(JSON.parse(ok.calls[0]!.body)).toEqual({ pack: 'video', lang: 'ru' });
    for (const status of [404, 429, 502]) expect(await httpCardApi(API, HMAC_KEY, fake(() => ({ status })).f).packInvoice(7, 'video', 'ru')).toEqual({ ok: false, error: 'UNAVAILABLE' });
    expect(await httpCardApi(API, HMAC_KEY, fake(() => ({ json: {} })).f).packInvoice(7, 'video', 'ru')).toEqual({ ok: false, error: 'UNAVAILABLE' });
  });
  it('unlockPoints: posts the key to /unlock-points; 200 is ok, each refusal is its own value, anything else is unavailable', async () => {
    const ok = fake(() => ({ json: { charged: 3, balance: 2, duplicate: false } }));
    expect(await httpCardApi(API, HMAC_KEY, ok.f).unlockPoints(7, 'k'.repeat(16))).toEqual({ ok: true });
    expect(ok.calls[0]!.url).toBe(`${API}/internal/users/7/card/unlock-points`);
    expect(JSON.parse(ok.calls[0]!.body)).toEqual({ key: 'k'.repeat(16) });
    const refuse = (status: number, error: string) => httpCardApi(API, HMAC_KEY, fake(() => ({ status, json: { error } })).f).unlockPoints(7, 'k'.repeat(16));
    expect(await refuse(409, 'INSUFFICIENT_POINTS')).toEqual({ ok: false, error: 'INSUFFICIENT_POINTS' });
    expect(await refuse(409, 'ALREADY_OWNED')).toEqual({ ok: false, error: 'OWNED' });
    expect(await refuse(502, 'PAYMENT_UNAVAILABLE')).toEqual({ ok: false, error: 'UNAVAILABLE' });
    expect(await refuse(400, 'INVALID_BODY')).toEqual({ ok: false, error: 'UNAVAILABLE' });
  });
  it('startJob: the body carries the key (and free for a wish); 202 is a job, each refusal is its own value', async () => {
    const { f, calls } = fake(() => ({ status: 202, json: { jobId: 'j1', created: true, charged: 2 } }));
    const api = httpCardApi(API, HMAC_KEY, f);
    expect(await api.startJob(7, { kind: 'card_video', params: look, key: 'k'.repeat(16) })).toEqual({ ok: true, jobId: 'j1', charged: 2 });
    expect(JSON.parse(calls[0]!.body)).toEqual({ kind: 'card_video', params: look, idempotencyKey: 'k'.repeat(16) });
    expect(calls[0]!.url).toBe(`${API}/internal/users/7/card/jobs`);
    await api.startJob(7, { kind: 'card_wish', params: { recipientKind: 'friend', language: 'uz' }, key: 'k'.repeat(16), free: true });
    expect(JSON.parse(calls[1]!.body)).toEqual({ kind: 'card_wish', params: { recipientKind: 'friend', language: 'uz' }, idempotencyKey: 'k'.repeat(16), free: true });
    const refuse = (status: number, error: string) => httpCardApi(API, HMAC_KEY, fake(() => ({ status, json: { error } })).f).startJob(7, { kind: 'card_image', params: look, key: 'k'.repeat(16) });
    expect(await refuse(409, 'INSUFFICIENT_POINTS')).toEqual({ ok: false, error: 'INSUFFICIENT_POINTS' });
    expect(await refuse(403, 'DESIGN_LOCKED')).toEqual({ ok: false, error: 'DESIGN_LOCKED' });
    expect(await refuse(422, 'TEXT_BLOCKED')).toEqual({ ok: false, error: 'TEXT_BLOCKED' });
    expect(await refuse(429, 'RATE_LIMITED')).toEqual({ ok: false, error: 'RATE_LIMITED' });
    expect(await refuse(502, 'PAYMENT_UNAVAILABLE')).toEqual({ ok: false, error: 'UNAVAILABLE' });
    expect(await refuse(400, 'INVALID_BODY')).toEqual({ ok: false, error: 'UNAVAILABLE' });
  });
  it('job: asks the state with the key and language when given; a 404 or a bad body throws', async () => {
    const { f, calls } = fake(() => ({ json: { state: 'done', text: 'Salom', hasFile: false } }));
    const api = httpCardApi(API, HMAC_KEY, f);
    expect(await api.job(7, 'a-b', { key: 'k'.repeat(16), lang: 'uz' })).toEqual({ state: 'done', text: 'Salom', hasFile: false });
    expect(calls[0]!.url).toBe(`${API}/internal/users/7/card/jobs/a-b?key=${'k'.repeat(16)}&lang=uz`);
    await api.job(7, 'a-b', {});
    expect(calls[1]!.url).toBe(`${API}/internal/users/7/card/jobs/a-b`);
    await expect(httpCardApi(API, HMAC_KEY, fake(() => ({ status: 404 })).f).job(7, 'x', {})).rejects.toThrow();
    await expect(httpCardApi(API, HMAC_KEY, fake(() => ({ json: { state: 'weird', text: null, hasFile: false } })).f).job(7, 'x', {})).rejects.toThrow();
  });
  it('file: the bytes of the answer, signed; a failure throws', async () => {
    const { f, calls } = fake(() => ({ bytes: new Uint8Array([9, 8, 7]) }));
    expect([...await httpCardApi(API, HMAC_KEY, f).file(7, 'j1')]).toEqual([9, 8, 7]);
    expect(calls[0]!.url).toBe(`${API}/internal/users/7/card/jobs/j1/file`);
    expect(calls[0]!.headers['x-internal-signature']).toMatch(/^[0-9a-f]{64}$/);
    await expect(httpCardApi(API, HMAC_KEY, fake(() => ({ status: 404 })).f).file(7, 'j1')).rejects.toThrow(/HTTP 404/);
  });
  it('the ledger adapter hands on which premium design a payment opened', async () => {
    const l = httpLedger('http://ledger.test', HMAC_KEY, fake(() => ({ json: { duplicate: false, kind: 'item', design: 'atlas' } })).f);
    expect(await l.paid({ userId: 7, telegramChargeId: 'c', invoicePayload: 'inv:x', totalAmount: 15 })).toEqual({ duplicate: false, design: 'atlas' });
    const plain = httpLedger('http://ledger.test', HMAC_KEY, fake(() => ({ json: { duplicate: true } })).f);
    expect(await plain.paid({ userId: 7, telegramChargeId: 'c', invoicePayload: 'inv:x', totalAmount: 15 })).toEqual({ duplicate: true });
  });
});

const tgErr = (code: number, description = 'd') => new GrammyError('x', { ok: false, error_code: code, description }, 'm', {});
const bytes = new Uint8Array([1, 2, 3]);
const btn = [[{ text: 'a', callbackData: 'c:x' }]];
const styled = [[{ text: 'a', callbackData: 'c:x', style: 'primary' as const }]];

describe('ARCHA.64 K7: the portrait ports', () => {
  it('uploadSelfie: posts the photo as base64 to /selfie; 201 with a ref is stored, each refusal is its own value', async () => {
    const ok = fake(() => ({ status: 201, json: { ref: 'sf-7-x.jpg' } }));
    expect(await httpCardApi(API, HMAC_KEY, ok.f).uploadSelfie(7, new Uint8Array([0xff, 0xd8, 0xff, 1]))).toEqual({ ok: true, ref: 'sf-7-x.jpg' });
    expect(ok.calls[0]!.url).toBe(`${API}/internal/users/7/card/selfie`);
    expect(JSON.parse(ok.calls[0]!.body)).toEqual({ image: Buffer.from([0xff, 0xd8, 0xff, 1]).toString('base64') });
    const bad = (status: number, error?: string) => httpCardApi(API, HMAC_KEY, fake(() => ({ status, json: error ? { error } : {} })).f).uploadSelfie(7, new Uint8Array([1]));
    expect(await bad(422, 'NOT_AN_IMAGE')).toEqual({ ok: false, error: 'NOT_AN_IMAGE' });
    expect(await bad(422, 'FILE_TOO_LARGE')).toEqual({ ok: false, error: 'TOO_BIG' });
    expect(await bad(413)).toEqual({ ok: false, error: 'TOO_BIG' });
    expect(await bad(429)).toEqual({ ok: false, error: 'RATE_LIMITED' });
    expect(await bad(502)).toEqual({ ok: false, error: 'UNAVAILABLE' });
    expect(await httpCardApi(API, HMAC_KEY, fake(() => ({ status: 201, json: {} })).f).uploadSelfie(7, new Uint8Array([1]))).toEqual({ ok: false, error: 'UNAVAILABLE' });   // 201 without a ref is nothing stored
  });
  it('startPortrait: the body carries style, the stored selfie, the language and the key (and the words only for a custom style); refusals are values', async () => {
    const ok = fake(() => ({ status: 202, json: { jobId: 'j9', created: true, charged: 6 } }));
    const api = httpCardApi(API, HMAC_KEY, ok.f);
    expect(await api.startPortrait(7, { style: 'anime', ref: 'sf-7-x.jpg', language: 'ru', key: 'k'.repeat(16) })).toEqual({ ok: true, jobId: 'j9', charged: 6 });
    expect(ok.calls[0]!.url).toBe(`${API}/internal/users/7/card/portrait`);
    expect(JSON.parse(ok.calls[0]!.body)).toEqual({ style: 'anime', ref: 'sf-7-x.jpg', language: 'ru', idempotencyKey: 'k'.repeat(16) });
    await api.startPortrait(7, { style: 'custom', prompt: 'a knight', ref: 'sf-7-x.jpg', language: 'en', key: 'k'.repeat(16) });
    expect(JSON.parse(ok.calls[1]!.body)).toMatchObject({ style: 'custom', prompt: 'a knight' });
    const refuse = (status: number, error: string) => httpCardApi(API, HMAC_KEY, fake(() => ({ status, json: { error } })).f).startPortrait(7, { style: 'oil', ref: 'sf-7-x.jpg', language: 'uz', key: 'k'.repeat(16) });
    expect(await refuse(409, 'INSUFFICIENT_POINTS')).toEqual({ ok: false, error: 'INSUFFICIENT_POINTS' });
    expect(await refuse(422, 'TEXT_BLOCKED')).toEqual({ ok: false, error: 'TEXT_BLOCKED' });
    expect(await refuse(429, 'RATE_LIMITED')).toEqual({ ok: false, error: 'RATE_LIMITED' });
    expect(await refuse(404, 'NOT_FOUND')).toEqual({ ok: false, error: 'UNAVAILABLE' });
    expect(await refuse(502, 'PAYMENT_UNAVAILABLE')).toEqual({ ok: false, error: 'UNAVAILABLE' });
  });
  it('sendAlbum sends the samples as one media group and returns the message ids; downloadPhoto reads the Telegram file (null when gone or too big)', async () => {
    const sent: unknown[][] = [];
    const tg = grammyCardTelegram({ sendMediaGroup: async (...a: unknown[]) => { sent.push(a); return [{ message_id: 5 }, { message_id: 6 }]; } } as never);
    expect(await tg.sendAlbum(9, [{ bytes: new Uint8Array([1]), caption: 'cap' }, { bytes: new Uint8Array([2]) }])).toEqual([5, 6]);
    expect((sent[0]![1] as Array<Record<string, unknown>>).map((m) => [m['type'], m['caption']])).toEqual([['photo', 'cap'], ['photo', undefined]]);
    const real = globalThis.fetch;
    try {
      globalThis.fetch = (async (u: string) => ({ ok: true, arrayBuffer: async () => new Uint8Array([7, 7]).buffer, url: u })) as never;
      const ok = grammyCardTelegram({ getFile: async () => ({ file_path: 'photos/a.jpg', file_size: 100 }), token: 'TOK' } as never);
      expect([...(await ok.downloadPhoto('f1'))!]).toEqual([7, 7]);
      expect(await grammyCardTelegram({ getFile: async () => ({ file_path: 'photos/a.jpg', file_size: 9_000_000 }), token: 'TOK' } as never).downloadPhoto('f1')).toBeNull();
      expect(await grammyCardTelegram({ getFile: async () => ({ file_size: 1 }), token: 'TOK' } as never).downloadPhoto('f1')).toBeNull();
      expect(await grammyCardTelegram({ getFile: async () => { throw tgErr(400, 'wrong file_id'); }, token: 'TOK' } as never).downloadPhoto('f1')).toBeNull();
      await expect(grammyCardTelegram({ getFile: async () => { throw tgErr(403, 'blocked'); }, token: 'TOK' } as never).downloadPhoto('f1')).rejects.toBeInstanceOf(BlockedError);
    } finally { globalThis.fetch = real; }
  });
});

describe('grammyCardTelegram', () => {
  it('sendText returns the message id and passes the buttons', async () => {
    const calls: unknown[][] = [];
    const tg = grammyCardTelegram({ sendMessage: async (...a: unknown[]) => { calls.push(a); return { message_id: 41 }; } } as never);
    expect(await tg.sendText(5, 'hi', btn)).toBe(41);
    expect(calls[0]).toMatchObject([5, 'hi', { reply_markup: { inline_keyboard: [[{ text: 'a', callback_data: 'c:x' }]] } }]);
    await tg.sendText(5, 'plain');
    expect((calls[1]![2] as Record<string, unknown>).reply_markup).toBeUndefined();
  });
  it('a rejected colour (400) is retried plain; any other failure and a 403 (blocked) propagate', async () => {
    let n = 0; const used: unknown[] = [];
    const tg = grammyCardTelegram({ sendMessage: async (_c: number, _t: string, o: { reply_markup: { inline_keyboard: Array<Array<{ style?: string }>> } }) => { used.push(o.reply_markup.inline_keyboard[0]![0]!.style); if (++n === 1) throw tgErr(400); return { message_id: 1 }; } } as never);
    expect(await tg.sendText(5, 'hi', styled)).toBe(1);
    expect(used).toEqual(['primary', undefined]);
    await expect(grammyCardTelegram({ sendMessage: async () => { throw tgErr(403); } } as never).sendText(5, 'x', btn)).rejects.toBeInstanceOf(BlockedError);
    await expect(grammyCardTelegram({ sendMessage: async () => { throw tgErr(500); } } as never).sendText(5, 'x', btn)).rejects.toBeInstanceOf(GrammyError);
  });
  it('editText: true when edited or not modified, false when the message is gone, an error otherwise; empty buttons remove the keyboard', async () => {
    const seen: unknown[] = [];
    const mk = (e?: Error) => grammyCardTelegram({ editMessageText: async (...a: unknown[]) => { seen.push(a); if (e) throw e; return true; } } as never);
    expect(await mk().editText(5, 9, 'x', btn)).toBe(true);
    expect(await mk().editText(5, 9, 'x', [])).toBe(true);
    expect((seen[1] as unknown[][])[3]).toMatchObject({ reply_markup: { inline_keyboard: [] } });
    expect(await mk(tgErr(400, 'Bad Request: message is not modified')).editText(5, 9, 'x', btn)).toBe(true);
    expect(await mk(tgErr(400, 'Bad Request: message to edit not found')).editText(5, 9, 'x', btn)).toBe(false);
    expect(await mk(tgErr(400, "Bad Request: message can't be edited")).editText(5, 9, 'x', btn)).toBe(false);
    await expect(mk(tgErr(429, 'Too Many Requests')).editText(5, 9, 'x', btn)).rejects.toBeInstanceOf(GrammyError);
    await expect(mk(tgErr(403, 'blocked')).editText(5, 9, 'x', btn)).rejects.toBeInstanceOf(BlockedError);
  });
  it('sendPhoto returns the message id and the largest size file_id', async () => {
    const tg = grammyCardTelegram({ sendPhoto: async () => ({ message_id: 7, photo: [{ file_id: 'small' }, { file_id: 'big' }] }) } as never);
    expect(await tg.sendPhoto(5, bytes, 'cap', btn)).toEqual({ messageId: 7, fileId: 'big' });
  });
  it('editPhoto: the new file_id; "not modified" keeps the old picture (empty id); a gone message is null; other errors propagate', async () => {
    const mk = (r: unknown) => grammyCardTelegram({ editMessageMedia: async () => { if (r instanceof Error) throw r; return r; } } as never);
    expect(await mk({ message_id: 7, photo: [{ file_id: 'a' }, { file_id: 'b' }] }).editPhoto(5, 7, bytes, undefined, btn)).toEqual({ fileId: 'b' });
    expect(await mk(true).editPhoto(5, 7, bytes, 'c', btn)).toEqual({ fileId: '' });
    expect(await mk(tgErr(400, 'Bad Request: message is not modified')).editPhoto(5, 7, bytes, 'c', btn)).toEqual({ fileId: '' });
    expect(await mk(tgErr(400, 'Bad Request: message to edit not found')).editPhoto(5, 7, bytes, 'c', btn)).toBeNull();
    await expect(mk(tgErr(500)).editPhoto(5, 7, bytes, 'c', btn)).rejects.toBeInstanceOf(GrammyError);
  });
  it('the caption is sent only when there is one (no mark, no link, no caption)', async () => {
    const seen: Array<Record<string, unknown>> = [];
    const tg = grammyCardTelegram({
      sendPhoto: async (_c: number, _f: unknown, o: Record<string, unknown>) => { seen.push(o); return { message_id: 1, photo: [{ file_id: 'f' }] }; },
      editMessageMedia: async (_c: number, _m: number, media: Record<string, unknown>) => { seen.push(media); return true; },
      sendVideo: async (_c: number, _f: unknown, o: Record<string, unknown>) => { seen.push(o); return { message_id: 2 }; },
    } as never);
    await tg.sendPhoto(5, bytes, 'cap'); await tg.sendPhoto(5, bytes, undefined);
    await tg.editPhoto(5, 1, bytes, 'cap'); await tg.editPhoto(5, 1, bytes, undefined);
    expect(await tg.sendVideo(5, bytes, 'cap', btn)).toBe(2); await tg.sendVideo(5, bytes, undefined);
    expect(seen.map((o) => o.caption)).toEqual(['cap', undefined, 'cap', undefined, 'cap', undefined]);
  });
  it('deleteMessage: an already deleted message is fine; a blocked chat is not', async () => {
    await grammyCardTelegram({ deleteMessage: async () => true } as never).deleteMessage(5, 1);
    await grammyCardTelegram({ deleteMessage: async () => { throw tgErr(400, 'message to delete not found'); } } as never).deleteMessage(5, 1);
    await expect(grammyCardTelegram({ deleteMessage: async () => { throw tgErr(403); } } as never).deleteMessage(5, 1)).rejects.toBeInstanceOf(BlockedError);
  });
});

describe('inline answer with a picture', () => {
  it('a photo result goes out as a cached photo with its caption; an article stays an article', async () => {
    const sent: Array<Array<Record<string, unknown>>> = [];
    const tg = grammyTelegram({ answerInlineQuery: async (_id: string, r: Array<Record<string, unknown>>) => { sent.push(r); return true; } } as never);
    await tg.answerInlineQuery('q', [
      { id: 'card', title: 'T', text: '', photo: { fileId: 'FID', caption: 'cap' } },
      { id: 'a', title: 'A', text: 'hello' },
    ], 5);
    expect(sent[0]).toEqual([
      { type: 'photo', id: 'card', photo_file_id: 'FID', title: 'T', caption: 'cap' },
      { type: 'article', id: 'a', title: 'A', input_message_content: { message_text: 'hello' } },
    ]);
    await tg.answerInlineQuery('q', [{ id: 'card', title: 'T', text: '', photo: { fileId: 'FID' } }], 5);
    expect(sent[1]![0]).not.toHaveProperty('caption');
  });
});
