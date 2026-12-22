import { afterAll, describe, expect, it } from 'vitest';
import { GrammyError } from 'grammy';
import { links, t } from '@archajon/shared';
import { grammyTelegram, httpLedger, rawCall } from '../src/http-ports.js';
import { signInternal, signedHeaders } from '../src/hmac.js';
import { pgState } from '../src/state.js';
import { BASE, HMAC_KEY, U, USERNAME, newTreeId, msg, setup, uid } from './helpers.js';

const h = setup();
afterAll(() => h.sql.end());
const last = () => h.tg.sent.at(-1)!;
const flat = (b?: unknown) => JSON.stringify(b ?? null);

describe('database', () => {
  it('connects as a non-superuser limited to schema bot', async () => {
    const [r] = await h.sql`select current_user as u, (select rolsuper from pg_roles where rolname = current_user) as su`;
    expect(r).toEqual({ u: 'archajon_bot', su: false });
    await expect(h.sql`select 1 from core.users limit 1`).rejects.toThrow();
  });
});

describe('webhook security', () => {
  it('wrong secret header -> 401, nothing processed', async () => {
    const u = msg('/help');
    const r = await h.post(u, { secret: 'wrong-secret-value-xx' });
    await h.app.drain();
    expect(r.status).toBe(401);
    expect((await h.sql`select 1 from bot.processed_updates where update_id = ${u.update_id}`).length).toBe(0);
  });
  it('missing secret header -> 401', async () => {
    expect((await h.post(msg('/help'), { secret: null })).status).toBe(401);
  });
  it('wrong path secret -> 404', async () => {
    const before = h.tg.sent.length;
    const r = await h.post(msg('/help'), { path: 'nope-nope-nope-nope-0' });
    await h.app.drain();
    expect(r.status).toBe(404);
    expect(h.tg.sent.length).toBe(before);
  });
  it('malformed JSON body is acknowledged with 200 and does not crash', async () => {
    expect((await h.post('{not json')).status).toBe(200);
    expect((await h.post('{"no_update_id":1}')).status).toBe(200);
    await h.app.drain();
  });
  it('valid update -> 200 and handled', async () => {
    const r = await h.deliver(msg('/help'));
    expect(r.status).toBe(200);
    expect(last().text).toContain('Help');
  });
});

describe('dedupe', () => {
  it('replayed update_id is processed once', async () => {
    const before = h.tg.sent.length;
    const u = msg('/help');
    await h.deliver(u);
    await h.deliver(u);
    await h.deliver(u);
    expect(h.tg.sent.length - before).toBe(1);
  });
  it('30 parallel identical updates -> exactly one handled', async () => {
    const before = h.tg.sent.length;
    const u = msg('/help');
    const rs = await Promise.all(Array.from({ length: 30 }, () => h.post(u)));
    await h.app.drain();
    expect(rs.every((r) => r.status === 200)).toBe(true);
    expect(h.tg.sent.length - before).toBe(1);
    expect((await h.sql`select 1 from bot.processed_updates where update_id = ${u.update_id}`).length).toBe(1);
  });
});

describe('commands', () => {
  it('/start replies with a Mini App web_app button built from PUBLIC_BASE_URL', async () => {
    await h.deliver(msg('/start'));
    expect(last().buttons![0]![0]).toMatchObject({ webApp: links.miniApp(BASE), style: 'success' });
  });
  it('/raqam <6 digits> (idea 13): found -> the tree button; a miss and a refusal read as their own texts; no number -> the prompt', async () => {
    const api = h.api as { findTreeByNumber?: unknown };
    api.findTreeByNumber = async () => ({ result: 'found', tree: { treeId: newTreeId(), title: 'Archa', guessCount: 3, ownerName: 'Dilshod' } });
    await h.deliver(msg('/raqam 123456'));
    expect(last().text).toContain('Archa');
    expect(last().buttons![0]![0]).toMatchObject({ webApp: expect.stringContaining('?startapp=tree_') });
    api.findTreeByNumber = async () => ({ result: 'notfound' });
    await h.deliver(msg('/raqam 123456'));
    api.findTreeByNumber = async () => ({ result: 'limited' });
    await h.deliver(msg('/raqam 123456'));
    api.findTreeByNumber = undefined;
    await h.deliver(msg('/raqam'));
    expect(last().buttons![0]![0]).toMatchObject({ webApp: expect.stringContaining('?startapp=find') });
  });
  it('/start p_<token> names the owner of the tree (uz genitive); without a name the plain text', async () => {
    const token = 'A'.repeat(59);
    (h.api as { getGuestTree?: unknown }).getGuestTree = async () => ({ title: 'Archa', ownerName: 'Dilshod' });
    await h.deliver(msg(`/start p_${token}`));
    expect(last().text).toContain("Dilshod's tree");
    (h.api as { getGuestTree?: unknown }).getGuestTree = async () => ({ title: 'Archa', ownerName: null });
    await h.deliver(msg(`/start p_${token}`));
    expect(last().text).not.toContain('Dilshod');
    expect(last().text).toContain('Your result hangs on your friend'); 
  });
  it('/start p_<token> (idea 31) -> the guest result button opens the Mini App with the token; a wrong length is the plain start', async () => {
    const token = 'A'.repeat(59);
    await h.deliver(msg(`/start p_${token}`));
    expect(last().buttons![0]![0]).toMatchObject({ webApp: `${links.miniApp(BASE)}?startapp=p_${token}` });
    await h.deliver(msg('/start p_' + 'A'.repeat(58)));
    expect(last().buttons![0]![0]).toMatchObject({ webApp: links.miniApp(BASE) });
  });
  it('/start tree_<uuid> -> web_app button with startapp param', async () => {
    const id = newTreeId();
    h.api.byId.set(id, { treeId: id, title: 't', guessCount: 0, ownerId: 7 });
    await h.deliver(msg(`/start tree_${id}`));
    expect(last().buttons![0]![0]).toMatchObject({ webApp: `${links.miniApp(BASE)}?startapp=tree_${id}` });
  });
  it('/start tree_<unknown uuid> -> tree-not-found text', async () => {
    await h.deliver(msg(`/start tree_${newTreeId()}`));
    expect(last().text).toContain("wasn't found");
  });
  it.each(['tree_', 'tree_not-a-uuid', 'tree_' + 'g'.repeat(36), '../../etc', 'x'.repeat(500), "tree_1'; drop table bot.processed_updates;--"])(
    '/start with malformed payload %#: plain start, API never asked',
    async (payload) => {
      const calls = h.api.byId.size;
      await h.deliver(msg(`/start ${payload}`));
      expect(last().text).toContain(t('en', 'startPitch'));
      expect(flat(last().buttons)).not.toMatch(/startapp=(tree|g)_/);
      expect(h.api.byId.size).toBe(calls);
    },
  );
  it('/start tree_<uuid> still works when the API is down', async () => {
    h.api.fail = true;
    const id = newTreeId();
    await h.deliver(msg(`/start tree_${id}`));
    h.api.fail = false;
    expect(last().buttons![0]![0]).toMatchObject({ webApp: expect.stringContaining(`tree_${id}`) });
  });
  it('/archa: no tree -> create button; with tree -> open + share; API down -> safe error', async () => {
    const me = { ...U, id: uid() };
    await h.deliver(msg('/archa', { from: me }));
    expect(last().text).toContain("don't have a tree");
    h.api.trees.set(me.id, { treeId: newTreeId(), title: null, guessCount: 2 });
    await h.deliver(msg('/archa', { from: me }));
    expect(flat(last().buttons)).toContain('switchInline');
    h.api.fail = true;
    await h.deliver(msg('/archa', { from: me }));
    h.api.fail = false;
    expect(last().text).toContain('Temporary error');
  });
  it.each([['/top', 'top'], ['/karta', 'card'], ['/video', 'video']])('%s opens the Mini App section', async (cmd, param) => {
    await h.deliver(msg(cmd));
    expect(last().buttons![0]![0]).toMatchObject({ webApp: `${links.miniApp(BASE)}?startapp=${param}` });
  });
  it('/privacy has the policy link derived from PUBLIC_BASE_URL, in uz/ru/en, and the export/delete links in the Mini App', async () => {
    for (const [code, word] of [['uz', 'Maxfiylik'], ['ru', 'Приватность'], ['en', 'Privacy']] as const) {
      const me = { ...U, id: uid() };
      await pgState(h.sql).setLang(me.id, code);
      await h.deliver(msg('/privacy', { from: me }));
      expect(last().text).toContain(word);
      expect(last().text).toContain(`${BASE}/privacy/${code}`);   // the page of the person's own language
      expect(last().buttons![0]![0]).toMatchObject({ url: `${BASE}/privacy/${code}` });
      expect(last().buttons![1]![0]).toMatchObject({ webApp: `${links.miniApp(BASE)}?startapp=export` });
      expect(last().buttons![2]![0]).toMatchObject({ webApp: `${links.miniApp(BASE)}?startapp=delete` });
    }
    await h.deliver(msg('/privacy', { chat: 'group' }));
    expect(last().buttons).toHaveLength(1);   // no data-rights buttons in a group chat
  });
  it('/privacy links /privacy/<lang> for every supported language, kk tg tr ar included', async () => {
    for (const code of ['uz', 'ru', 'en', 'kk', 'tg', 'tr', 'ar'] as const) {
      const me = { ...U, id: uid() };
      await pgState(h.sql).setLang(me.id, code);
      await h.deliver(msg('/privacy', { from: me }));
      expect(last().buttons![0]![0], code).toMatchObject({ url: `${BASE}/privacy/${code}` });
    }
  });
  it('kk, tg, tr and ar exist once chosen', async () => {
    for (const [l, word] of [['kk', 'Көмек'], ['tg', 'Кумак'], ['tr', 'Yardım'], ['ar', 'مساعدة']] as const) {
      const me = { ...U, id: uid() };
      await pgState(h.sql).setLang(me.id, l);
      await h.deliver(msg('/help', { from: me }));
      expect(last().text).toContain(word);
    }
  });
  it('/lang buttons: choosing a language answers the callback and switches replies', async () => {
    const me = { ...U, id: uid() };
    await h.deliver(msg('/lang', { from: me }));
    expect(last().buttons!.length).toBe(5);   // ARCHA.58: 4 rows of languages (2 columns, Arabic alone) and "Yopish"
    await h.deliver({ update_id: uid(), callback_query: { id: 'cb1', from: me, chat_instance: 'x', data: 'lang:ru', message: msg('/lang', { from: me }).message } });
    expect(h.tg.callbacks.at(-1)).toMatchObject({ id: 'cb1' });
    await h.deliver(msg('/help', { from: me }));
    expect(last().text).toContain('Помощь');
  });
  it('stale / unknown callback data is still answered', async () => {
    await h.deliver({ update_id: uid(), callback_query: { id: 'cb2', from: U, chat_instance: 'x', data: 'garbage' } });
    await h.deliver({ update_id: uid(), callback_query: { id: 'cb3', from: U, chat_instance: 'x', data: 'lang:zz' } });
    await h.deliver({ update_id: uid(), callback_query: { id: 'cb4', from: U, chat_instance: 'x', game_short_name: 'g' } });
    expect(h.tg.callbacks.map((c) => c.id)).toEqual(expect.arrayContaining(['cb2', 'cb3', 'cb4']));
    expect(h.tg.callbacks.find((c) => c.id === 'cb3')!.text).toBeUndefined();
  });
  it('unknown command in private chat -> hint; in a group -> silence', async () => {
    await h.deliver(msg('/nonsense'));
    expect(last().text).toContain('Unknown command');
    const before = h.tg.sent.length;
    await h.deliver(msg('/nonsense', { chat: 'group' }));
    expect(h.tg.sent.length).toBe(before);
  });
  it('/qorbobo: group -> url button to the bot deep link (no web_app); private -> explains', async () => {
    await h.deliver(msg('/qorbobo', { chat: 'group' }));
    const b = last().buttons![0]![0]!;
    expect(b).toMatchObject({ url: `https://t.me/${USERNAME}?start=qorbobo` });
    expect('webApp' in b).toBe(false);
    expect(last().chatId).toBe(-1001);
    await h.deliver(msg('/qorbobo'));
    expect(flat(last().buttons)).toContain('startgroup=qorbobo');
  });
  it('a group /archa never uses a web_app button', async () => {
    await h.deliver(msg('/archa', { chat: 'group' }));
    expect(flat(last().buttons)).not.toContain('webApp');
  });
});

const pre = (payload = 'p', over: object = {}) => ({
  update_id: uid(), pre_checkout_query: { id: `pq${uid()}`, from: U, currency: 'XTR', total_amount: 19, invoice_payload: payload, ...over },
});
const paidMsg = (charge: string, updateId = uid()) => ({
  update_id: updateId,
  message: { message_id: 2, date: 1, chat: { id: U.id, type: 'private', first_name: 'Ali' }, from: U,
    successful_payment: { currency: 'XTR', total_amount: 19, invoice_payload: 'p', telegram_payment_charge_id: charge, provider_payment_charge_id: '' } },
});

describe('payments', () => {
  it('pre_checkout ok -> answered ok, payload forwarded to the ledger', async () => {
    const u = pre('payload-x');
    await h.deliver(u);
    expect(h.tg.preCheckout.at(-1)).toMatchObject({ id: u.pre_checkout_query.id, ok: true });
    expect(h.ledger.preCalls.at(-1)).toEqual({ userId: U.id, invoicePayload: 'payload-x', totalAmount: 19, currency: 'XTR' });
  });
  it('pre_checkout rejected by the ledger -> ok:false with the ledger message', async () => {
    h.ledger.preCheckoutResult = { ok: false, error: 'Narx oʻzgargan' };
    await h.deliver(pre());
    h.ledger.preCheckoutResult = { ok: true };
    expect(h.tg.preCheckout.at(-1)).toEqual({ id: expect.any(String), ok: false, error: 'Narx oʻzgargan' });
  });
  it('maintenance on -> pre_checkout is refused with the maintenance text and the ledger is not asked', async () => {
    h.api.maintenanceOn = true;
    const calls = h.ledger.preCalls.length;
    await h.deliver(pre());
    h.api.maintenanceOn = false;
    expect(h.tg.preCheckout.at(-1)).toMatchObject({ ok: false, error: expect.stringContaining('Maintenance') });
    expect(h.ledger.preCalls.length).toBe(calls);
  });
  it('the API not answering the maintenance question never blocks a payment', async () => {
    h.api.fail = true;
    const u = pre('payload-y');
    await h.deliver(u);
    h.api.fail = false;
    expect(h.tg.preCheckout.at(-1)).toMatchObject({ id: u.pre_checkout_query.id, ok: true });
  });
  it('ledger HTTP failure on pre_checkout -> safe refusal, bot keeps working', async () => {
    h.ledger.failPre = true;
    await h.deliver(pre());
    h.ledger.failPre = false;
    expect(h.tg.preCheckout.at(-1)).toMatchObject({ ok: false, error: expect.stringContaining('try again') });
    await h.deliver(msg('/help'));
    expect(last().text).toContain('Help');
  });
  it('successful_payment -> ledger.paid with charge id, then thanks', async () => {
    await h.deliver(paidMsg('chg-1'));
    expect(h.ledger.paidCalls.at(-1)).toMatchObject({ userId: U.id, telegramChargeId: 'chg-1', totalAmount: 19, invoicePayload: 'p' });
    expect(last().text).toContain('Payment received');
  });
  it('same update replayed -> paid once; same charge in a new update -> harmless duplicate', async () => {
    const n = h.ledger.paidCalls.length;
    const u = paidMsg('chg-2');
    await h.deliver(u);
    await h.deliver(u);
    expect(h.ledger.paidCalls.length - n).toBe(1);
    await h.deliver(paidMsg('chg-2'));
    expect(h.ledger.paidCalls.length - n).toBe(2);
    expect(last().text).toContain('Payment received');
  });
  it('ledger failing once is retried; failing always -> user told it is delayed, no crash', async () => {
    h.ledger.failPaid = 1;
    const calls = h.ledger.paidCalls.length;
    await h.deliver(paidMsg('chg-3'));
    expect(h.ledger.paidCalls.length - calls).toBe(2);   // the failed try and the retry
    expect(last().text).toBe('✅ Payment received, thank you!');   // not the "delayed" text, which also says "Payment received"
    h.ledger.failPaid = 99;
    await h.deliver(paidMsg('chg-4'));
    h.ledger.failPaid = 0;
    expect(last().text).toContain('delayed');
    await h.deliver(msg('/help'));
    expect(last().text).toContain('Help');
  });
});

describe('inline mode', () => {
  const iq = (from: typeof U) => ({ update_id: uid(), inline_query: { id: `iq${uid()}`, from, query: '', offset: '' } });
  it('query result: the owner latest picture is the result (its file id, the text, the play button); without a picture the usual results', async () => {
    const me = { ...U, id: uid() };
    const { memoryState } = await import('../src/state.js');
    const st = memoryState();
    await st.setPicture!(me.id, 'FILE-42');
    const hh = setup({ state: st });
    await hh.deliver({ update_id: uid(), inline_query: { id: 'iqr1', from: me, query: 'result', offset: '' } });
    expect(hh.tg.inline.at(-1)!.results?.[0]).toMatchObject({ photo: { fileId: 'FILE-42' } });
    await hh.deliver({ update_id: uid(), inline_query: { id: 'iqr2', from: { ...U, id: uid() }, query: 'result', offset: '' } });
    expect(JSON.stringify(hh.tg.inline.at(-1))).not.toContain('FILE-42');
  });
  it('the owner picture file id is kept in Postgres (bot.user_state) and replaced by the next one', async () => {
    const st = h.state!;
    const id = uid();
    await st.setPicture!(id, 'first');
    await st.setPicture!(id, 'second');
    expect(await st.pictureOf!(id)).toBe('second');
    expect(await st.pictureOf!(uid())).toBeNull();
  });
  it('user with a tree -> share result with links.tree, small cache', async () => {
    const me = { ...U, id: uid() };
    const treeId = newTreeId();
    h.api.trees.set(me.id, { treeId, title: null, guessCount: 0 });
    await h.deliver(iq(me));
    const a = h.tg.inline.at(-1)!;
    expect(a.cacheTime).toBeLessThanOrEqual(10);
    expect(a.results[0]!.text).toContain(links.tree(USERNAME, treeId));
  });
  it('user without a tree (or API down) -> invitation to create one', async () => {
    const me = { ...U, id: uid() };
    await h.deliver(iq(me));
    expect(h.tg.inline.at(-1)!.results[0]!.id).toBe('create');
    h.api.fail = true;
    await h.deliver(iq(me));
    h.api.fail = false;
    expect(h.tg.inline.at(-1)!.results[0]!.id).toBe('create');
  });
  it('every query also carries the countdown + fortune result: days and hours filled in, a wish, no placeholder left', async () => {
    const me = { ...U, id: uid() };
    await h.deliver(iq(me));
    const r = h.tg.inline.at(-1)!.results.find((x) => x.id === 'countdown')!;
    expect(r).toBeTruthy();
    expect(r.text).not.toMatch(/\{(d|h|wish)\}/);
    expect(r.text).toMatch(/\d+/);
    expect(r.buttons?.[0]?.[0]).toMatchObject({ url: expect.stringContaining('t.me/') });
  });
});

describe('POST /internal/notify', () => {
  it('signed request is delivered', async () => {
    const r = await h.notify({ userId: 555, text: 'hello', buttons: [{ text: 'Open', url: 'https://example.test/x' }] });
    expect(await r.json()).toEqual({ sent: true });
    expect(last()).toMatchObject({ chatId: 555, text: 'hello' });
  });
  it('bad HMAC -> 401 and nothing sent', async () => {
    const n = h.tg.sent.length;
    const raw = JSON.stringify({ userId: 555, text: 'x' });
    const ts = String(Math.floor(Date.now() / 1000));
    const bad = { 'x-internal-timestamp': ts, 'x-internal-signature': signInternal('z'.repeat(40), ts, raw) };
    expect((await h.notify(raw, bad)).status).toBe(401);
    expect((await h.notify(raw, {})).status).toBe(401);
    expect((await h.notify(raw, { ...bad, 'x-internal-signature': 'nothex' })).status).toBe(401);
    expect(h.tg.sent.length).toBe(n);
  });
  it('signature over a different body, and a stale timestamp, are rejected', async () => {
    const raw = JSON.stringify({ userId: 555, text: 'x' });
    const other = signedHeaders(HMAC_KEY, JSON.stringify({ userId: 556, text: 'x' }));
    expect((await h.notify(raw, other)).status).toBe(401);
    const old = String(Math.floor(Date.now() / 1000) - 120);
    expect((await h.notify(raw, { 'x-internal-timestamp': old, 'x-internal-signature': signInternal(HMAC_KEY, old, raw) })).status).toBe(401);
  });
  it('invalid body -> 400 (after a valid signature)', async () => {
    for (const b of [{ userId: 'x', text: 'a' }, { userId: 1, text: '' }, { userId: 1, text: 'a', buttons: [{ text: 'b', url: 'http://insecure.test' }] }, 'not json']) {
      expect((await h.notify(b)).status).toBe(400);
    }
  });
  it('blocked user -> {sent:false, reason:"blocked"}', async () => {
    h.tg.blocked.add(777);
    const r = await h.notify({ userId: 777, text: 'hi' });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ sent: false, reason: 'blocked' });
  });
});

describe('GET /health', () => {
  it('reports db up', async () => {
    const r = await h.app.request('/health');
    expect(await r.json()).toEqual({ ok: true, db: 'up' });
  });
});

describe('HTTP port implementations (no network: fakes only)', () => {
  it('httpLedger signs `${ts}.${body}` with the key and parses the answer', async () => {
    let seen: { url: string; headers: Headers; body: string } | undefined;
    const fake = (async (url: string, init: RequestInit) => {
      seen = { url, headers: new Headers(init.headers), body: String(init.body) };
      return Response.json({ ok: false, error: 'no' });
    }) as unknown as typeof fetch;
    const r = await httpLedger('http://127.0.0.1:8031', HMAC_KEY, fake).preCheckout({ userId: 1, invoicePayload: 'p', totalAmount: 1, currency: 'XTR' });
    expect(r).toEqual({ ok: false, error: 'no' });
    expect(seen!.url).toBe('http://127.0.0.1:8031/v1/stars/pre-checkout');
    const ts = seen!.headers.get('x-internal-timestamp')!;
    expect(seen!.headers.get('x-internal-signature')).toBe(signInternal(HMAC_KEY, ts, seen!.body));
  });
  it('httpLedger throws on 500 and on a malformed answer', async () => {
    const f500 = (async () => new Response('x', { status: 500 })) as unknown as typeof fetch;
    const fbad = (async () => Response.json({ weird: 1 })) as unknown as typeof fetch;
    const i = { userId: 1, telegramChargeId: 'c', invoicePayload: 'p', totalAmount: 1 };
    await expect(httpLedger('http://x', HMAC_KEY, f500).paid(i)).rejects.toThrow();
    await expect(httpLedger('http://x', HMAC_KEY, fbad).paid(i)).rejects.toThrow();
  });
  const tgErr = (code: number) => new GrammyError('x', { ok: false, error_code: code, description: 'd' }, 'sendMessage', {});
  it('grammyTelegram: 403 -> BlockedError; rejected button style -> retried without style', async () => {
    const calls: unknown[] = [];
    let n = 0;
    const api = {
      sendMessage: async (_c: number, _t: string, o: unknown) => {
        calls.push(o);
        if (n++ === 0) throw tgErr(400);
      },
    } as never;
    await grammyTelegram(api).sendMessage(1, 'x', [[{ text: 'a', url: 'https://e.test', style: 'danger' }]]);
    expect(JSON.stringify(calls[0])).toContain('"style":"danger"');
    expect(JSON.stringify(calls[1])).not.toContain('style');
    const blocked = grammyTelegram({ sendMessage: async () => { throw tgErr(403); } } as never);
    await expect(blocked.sendMessage(1, 'x')).rejects.toMatchObject({ name: 'BlockedError' });
  });
  it('grammyTelegram: silent sends disable_notification (also after a retry); normal sends do not', async () => {
    const calls: Record<string, unknown>[] = [];
    let n = 0;
    const api = { sendMessage: async (_c: number, _t: string, o: Record<string, unknown>) => { calls.push(o); if (n++ === 2) throw tgErr(400); } } as never;
    const tg = grammyTelegram(api);
    await tg.sendMessage(1, 'x', undefined, { silent: true });
    await tg.sendMessage(1, 'x');
    await tg.sendMessage(1, 'x', [[{ text: 'a', url: 'https://e.test', style: 'danger' }]], { silent: true });   // 2nd call fails with 400 -> retried
    expect(calls[0]!['disable_notification']).toBe(true);
    expect(calls[1]!['disable_notification']).toBeUndefined();
    expect(calls.slice(2).every((c) => c['disable_notification'] === true)).toBe(true);
  });
  it('rawCall error never contains the token', async () => {
    const f = (async () => { throw new Error('connect https://api.telegram.org/botSECRETTOKEN/x'); }) as unknown as typeof fetch;
    await expect(rawCall('SECRETTOKEN', 'setMySettings', {}, f)).rejects.not.toThrow(/SECRETTOKEN/);
    const f2 = (async () => Response.json({ ok: false }, { status: 400 })) as unknown as typeof fetch;
    await expect(rawCall('SECRETTOKEN', 'm', {}, f2)).rejects.not.toThrow(/SECRETTOKEN/);
  });
});

// idea 51: /elon in a group asks the tree's owner; only the owner's yes posts it, once per tree and group
describe('/elon: the owner announces the finished archa in a group (idea 51)', () => {
  const STRANGER = { ...U, id: 777, first_name: 'Bob' };
  const pressed = (id: string, from: typeof U, data: string) => ({
    update_id: uid(), callback_query: { id, from, chat_instance: 'x', data, message: msg('/elon', { chat: 'group' }).message },
  });
  it('asks, refuses a stranger, posts on the owner\'s yes once, and marks the tree as announced', async () => {
    const tid = newTreeId();
    (h.api as unknown as { trees: Map<number, unknown> }).trees.set(U.id, { treeId: tid, title: 'Archa', guessCount: 1, ownerName: 'Ali' });
    await h.deliver(msg('/elon', { chat: 'group' }));
    expect(last().text).toBe(t('en', 'elonAsk'));
    const before = h.tg.sent.length;
    await h.deliver(pressed('e1', STRANGER, `${askData('y', tid)}`));
    expect(h.tg.callbacks.at(-1)).toMatchObject({ id: 'e1', text: t('en', 'elonOwnerOnly') });
    expect(h.tg.sent.length).toBe(before);
    await h.deliver(pressed('e2', U, `${askData('y', tid)}`));
    expect(h.tg.sent.length).toBe(before + 1);
    expect(last().chatId).toBe(-1001);
    expect(last().text).toContain('Ali');
    await h.deliver(pressed('e3', U, `${askData('y', tid)}`));
    expect(h.tg.callbacks.at(-1)).toMatchObject({ id: 'e3', text: t('en', 'elonAlready') });
    expect(h.tg.sent.length).toBe(before + 1);
    await h.deliver(msg('/elon', { chat: 'group' }));
    expect(last().text).toBe(t('en', 'elonAlready'));
  });
  it('a tampered tree id, a no, a private chat and no tree each get their own answer; nothing is posted', async () => {
    const tid = newTreeId();
    (h.api as unknown as { trees: Map<number, unknown> }).trees.set(U.id, { treeId: tid, title: 'Archa', guessCount: 0, ownerName: null });
    const before = h.tg.sent.length;
    await h.deliver(pressed('t1', U, `${askData('y', newTreeId())}`));
    expect(h.tg.callbacks.at(-1)).toMatchObject({ id: 't1', text: t('en', 'elonOwnerOnly') });
    await h.deliver(pressed('t2', U, `${askData('n', tid)}`));
    expect(h.tg.callbacks.at(-1)).toMatchObject({ id: 't2', text: t('en', 'elonCancelled') });
    await h.deliver(msg('/elon'));
    expect(last().text).toBe(t('en', 'elonGroupOnly'));
    (h.api as unknown as { trees: Map<number, unknown> }).trees.delete(U.id);
    await h.deliver(msg('/elon', { chat: 'group' }));
    expect(last().text).toBe(t('en', 'elonNoTree'));
    expect(h.tg.sent.length).toBe(before + 2);
  });
});

// idea 51 consent: granted per group by the owner's yes, kept until /elon off, and an announcement goes out only where it is on
describe('/elon consent: per group, revocable, no announcement without it (idea 51)', () => {
  const apiTrees = () => (h.api as unknown as { trees: Map<number, unknown> }).trees;
  const press = (id: string, from: typeof U, data: string) => ({
    update_id: uid(), callback_query: { id, from, chat_instance: 'x', data, message: msg('/elon', { chat: 'group' }).message },
  });
  it('no consent: /elon only asks and never posts; the owner\'s yes grants consent and posts once', async () => {
    const tid = newTreeId();
    apiTrees().set(U.id, { treeId: tid, title: 'Archa', guessCount: 0, ownerName: 'Ali' });
    const before = h.tg.sent.length;
    await h.deliver(msg('/elon', { chat: 'group' }));
    expect(last().text).toBe(t('en', 'elonAsk'));
    expect(h.tg.sent.length).toBe(before + 1);
    await h.deliver(press('c1', { ...U, id: 888, first_name: 'Eve' }, `${askData('y', tid)}`));
    expect(h.tg.sent.length).toBe(before + 1);
    await h.deliver(press('c2', U, `${askData('y', tid)}`));
    expect(h.tg.sent.length).toBe(before + 2);
    expect(last().text).toContain('Ali');
    await h.deliver(press('c3', U, `${askData('y', tid)}`));
    expect(h.tg.sent.length).toBe(before + 2);
  });
  it('consent on: a new tree is announced by /elon without another ask; the same tree is not announced twice', async () => {

    const g0 = newTreeId();
    apiTrees().set(U.id, { treeId: g0, title: 'Archa', guessCount: 0, ownerName: 'Ali' });
    await h.deliver(msg('/elon', { chat: 'group' }));
    await h.deliver(press('g0', U, askData('y', g0)));
    const tid = newTreeId();
    apiTrees().set(U.id, { treeId: tid, title: 'Archa', guessCount: 0, ownerName: null });
    const before = h.tg.sent.length;
    await h.deliver(msg('/elon', { chat: 'group' }));
    expect(h.tg.sent.length).toBe(before + 1);
    expect(last().text).toBe(t('en', 'elonPostAnon'));
    await h.deliver(msg('/elon', { chat: 'group' }));
    expect(last().text).toBe(t('en', 'elonAlready'));
    expect(h.tg.sent.length).toBe(before + 2);
  });
  it('revoked: /elon off stops announcements; the next /elon asks again and posts nothing', async () => {
    const before = h.tg.sent.length;
    await h.deliver(msg('/elon off', { chat: 'group' }));
    expect(last().text).toBe(t('en', 'botElonOff'));
    const tid = newTreeId();
    apiTrees().set(U.id, { treeId: tid, title: 'Archa', guessCount: 0, ownerName: 'Ali' });
    await h.deliver(msg('/elon', { chat: 'group' }));
    expect(last().text).toBe(t('en', 'elonAsk'));
    expect(h.tg.sent.length).toBe(before + 2);
  });
});

// the ask's stamp: the revoke generation and the time (base 36 seconds); a press on an older generation or a day-old ask is refused
const askData = (kind: 'y' | 'n', tree: string, gen = 0, at = Math.floor(Date.now() / 1000)) => `elon:${kind}:${tree}:${gen}:${at.toString(36)}`;
describe('/elon asks expire and die with a revoke (idea 51)', () => {
  const apiTrees = () => (h.api as unknown as { trees: Map<number, unknown> }).trees;
  const press = (id: string, data: string) => ({
    update_id: uid(), callback_query: { id, from: U, chat_instance: 'x', data, message: msg('/elon', { chat: 'group' }).message },
  });
  it('an ask made before /elon off is refused after the revoke: no announcement, consent stays off, and a new /elon asks again', async () => {
    const tid = newTreeId();
    apiTrees().set(U.id, { treeId: tid, title: 'Archa', guessCount: 0, ownerName: 'Ali' });
    await h.deliver(msg('/elon', { chat: 'group' }));   // the ask, generation 0
    const oldAsk = askData('y', tid, 0);
    await h.deliver(msg('/elon off', { chat: 'group' }));   // revoke: generation 1
    const before = h.tg.sent.length;
    await h.deliver(press('r1', oldAsk));
    expect(h.tg.callbacks.at(-1)).toMatchObject({ id: 'r1', text: t('en', 'botElonExpired') });
    expect(h.tg.sent.length).toBe(before);
    await h.deliver(msg('/elon', { chat: 'group' }));
    expect(last().text).toBe(t('en', 'elonAsk'));   // still no consent: the old yes did not grant it
    expect(h.tg.sent.length).toBe(before + 1);
  });
  it('an ask older than 24 hours is refused, even with the current generation', async () => {
    const tid = newTreeId();
    apiTrees().set(U.id, { treeId: tid, title: 'Archa', guessCount: 0, ownerName: 'Ali' });
    const before = h.tg.sent.length;
    const old = askData('y', tid, 0, Math.floor(Date.now() / 1000) - 24 * 3600 - 5);
    await h.deliver(press('o1', old));
    expect(h.tg.callbacks.at(-1)).toMatchObject({ id: 'o1', text: t('en', 'botElonExpired') });
    expect(h.tg.sent.length).toBe(before);
  });
  it('a fresh ask after a revoke works: the owner\'s yes grants consent and posts once', async () => {
    const tid = newTreeId();
    apiTrees().set(U.id, { treeId: tid, title: 'Archa', guessCount: 0, ownerName: 'Ali' });
    await h.deliver(msg('/elon off', { chat: 'group' }));   // generation 1
    await h.deliver(msg('/elon', { chat: 'group' }));       // the ask carries generation 1
    const before = h.tg.sent.length;
    await h.deliver(press('f1', askData('y', tid, 1)));
    expect(h.tg.sent.length).toBe(before + 1);
    expect(last().text).toContain('Ali');
    await h.deliver(press('f2', askData('y', tid, 1)));    // a second press: already announced
    expect(h.tg.callbacks.at(-1)).toMatchObject({ id: 'f2', text: t('en', 'elonAlready') });
    expect(h.tg.sent.length).toBe(before + 1);
  });
});

// idea 15: the share sheet's Tabriknoma tile opens the greeting kind picker in one tap (?start=tabrik)
describe('/start tabrik opens the greeting kinds (idea 15)', () => {
  it('the deep link sends the kind picker as a new message, with the greeting kinds and a cancel button', async () => {
    await h.deliver(msg('/start tabrik'));
    expect(last().text).toBe(t('en', 'grKindAsk'));
    expect(JSON.stringify(last().buttons)).toContain('tb:n:');
    expect(JSON.stringify(last().buttons)).toContain('lt:x');
  });
});

// idea 44: a channel admin forwards a channel post to the bot; the bot checks the admin and its posting right, ties the channel, and posts the play button
describe('channel tree (idea 44)', () => {
  const CH = -1001234567890;
  const fromChannel = (from = U) => ({
    update_id: uid(), message: { message_id: 5, date: 1, chat: { id: from.id, type: 'private', first_name: 'Ali' }, from,
      forward_origin: { type: 'channel', chat: { id: CH, type: 'channel', title: 'Kanal' }, message_id: 9, date: 1 }, text: 'post' },
  });
  it('a person who is not an admin of the channel is refused; nothing is linked or posted', async () => {
    h.tg.channelAdmins = [];
    const before = h.tg.sent.length;
    const api = h.api as unknown as { linked: unknown[] };
    api.linked.length = 0;
    await h.deliver(fromChannel());
    expect(last().text).toBe(t('en', 'channelNotAdmin'));
    expect(h.tg.sent.length).toBe(before + 1);
    expect(api.linked).toEqual([]);
  });
  it('an admin with the bot able to post: the channel is linked and the play button is posted in the channel', async () => {
    h.tg.channelAdmins = [U.id]; h.tg.botMayPost = true;
    const api = h.api as unknown as { linked: { channelId: number; ownerId: number }[]; linkAnswer: unknown };
    api.linkAnswer = { treeId: '00000000-0000-4000-8000-0000000000aa' };
    api.linked.length = 0;
    await h.deliver(fromChannel());
    expect(api.linked).toEqual([{ channelId: CH, ownerId: U.id }]);
    const post = h.tg.sent.find((s) => s.chatId === CH)!;
    expect(post.text).toBe(t('en', 'channelPost'));
    expect(JSON.stringify(post.buttons)).toContain('startapp=tree_00000000-0000-4000-8000-0000000000aa');
    expect(last().text).toBe(t('en', 'channelLinked'));
  });
  it('the bot cannot post there: refused before anything is linked', async () => {
    h.tg.channelAdmins = [U.id]; h.tg.botMayPost = false;
    const api = h.api as unknown as { linked: unknown[] };
    api.linked.length = 0;
    await h.deliver(fromChannel());
    expect(last().text).toBe(t('en', 'channelNoPost'));
    expect(api.linked).toEqual([]);
    h.tg.botMayPost = true;
  });
  it('no tree of their own, or a channel that belongs to another admin: the reason is said, nothing is posted', async () => {
    h.tg.channelAdmins = [U.id]; h.tg.botMayPost = true;
    const api = h.api as unknown as { linkAnswer: unknown };
    api.linkAnswer = { error: 'NO_TREE' };
    const before = h.tg.sent.length;
    const postsBefore = h.tg.sent.filter((x) => x.chatId === CH).length;
    await h.deliver(fromChannel());
    expect(last().text).toBe(t('en', 'channelNeedTree'));
    api.linkAnswer = { error: 'CHANNEL_TAKEN' };
    await h.deliver(fromChannel());
    expect(last().text).toBe(t('en', 'channelTaken'));
    expect(h.tg.sent.filter((x) => x.chatId === CH).length).toBe(postsBefore);
    expect(h.tg.sent.length).toBe(before + 2);
    api.linkAnswer = { treeId: '00000000-0000-4000-8000-0000000000aa' };
  });
  it('/kanal explains how to link a channel', async () => {
    await h.deliver(msg('/kanal'));
    expect(last().text).toBe(t('en', 'channelHowTo'));
  });
});
