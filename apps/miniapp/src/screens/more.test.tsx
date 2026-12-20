// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../ui/Toast.tsx';

const h = vi.hoisted(() => ({ handler: null as unknown as (req: Request) => Response | Promise<Response> }));
vi.mock('../api/index.ts', async () => {
  const { createApi } = await import('../api/client.ts');
  return { api: createApi({ baseUrl: 'http://api.test', getToken: () => 't', fetch: ((r: Request) => Promise.resolve(h.handler(r))) as unknown as typeof fetch }) };
});
vi.mock('../boot.tsx', () => ({ useBoot: () => ({ boot: { status: 'ready' }, retry: () => {}, launch: { startParam: null } }) }));

const { I18nProvider } = await import('../i18n/index.tsx');
const { Letters, WriteLetter } = await import('./Letters.tsx');
const { LetterView } = await import('./letters/LetterView.tsx');
const { Home } = await import('./Home.tsx');
const { Promo, SendPoints, Refund, Transactions, shortRef, packStars } = await import('./Money.tsx');
const { TreeSettings } = await import('./TreeSettings.tsx');
const { AiNew, AiJob } = await import('./Ai.tsx');
const { RegionPick } = await import('./Region.tsx');
const { DataScreen } = await import('./Account.tsx');

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const calls: { method: string; path: string; body: unknown }[] = [];
const route = (table: Record<string, () => Response>) => async (req: Request) => {
  const path = new URL(req.url).pathname;
  calls.push({ method: req.method, path, body: req.method === 'GET' || req.method === 'DELETE' ? null : await req.clone().json().catch(() => null) });
  // the server's word on the gate (onboarding v2): open unless a test says otherwise
  const f = table[`${req.method} ${path}`] ?? (req.method === 'GET' && path === '/v1/me/consents' ? () => json({ required: { terms: 'v', privacy: 'v', marketing: 'v' }, consents: { terms: null, privacy: null, marketing: null }, accepted: true, age: { band: '18plus', allowed: true } }) : undefined);
  return f ? f() : json({ error: 'NOT_FOUND' }, 404);
};
function mount(initial: string) {
  const router = createMemoryRouter([
    { path: '/letters', element: <Letters /> }, { path: '/letters/:id', element: <LetterView /> }, { path: '/letter/new/:treeId', element: <WriteLetter /> }, { path: '/g/:id', element: <p>guess</p> },
    { path: '/promo', element: <Promo /> }, { path: '/send', element: <SendPoints /> }, { path: '/refund', element: <Refund /> }, { path: '/transactions', element: <Transactions /> }, { path: '/wallet', element: <p>wallet</p> },
    { path: '/tree/settings', element: <TreeSettings /> }, { path: '/home', element: <Home /> }, { path: '/profile', element: <p>profile</p> },
    { path: '/ai/new/:kind', element: <AiNew /> }, { path: '/ai/job/:id', element: <AiJob /> }, { path: '/region', element: <RegionPick /> }, { path: '/board', element: <p>board</p> }, { path: '/data', element: <DataScreen /> },
  ], { initialEntries: [initial] });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><I18nProvider><ToastProvider><RouterProvider router={router} /></ToastProvider></I18nProvider></QueryClientProvider>);
  return router;
}
beforeEach(() => { localStorage.clear(); localStorage.setItem('archajon.lang', 'uz'); calls.length = 0; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const TREE = { id: '11111111-1111-4111-8111-111111111111', title: 'Archam', topic: 'friends', level: 'plain', ownerName: 'Anvar', isOwner: true, guessCount: 1, ornaments: [] };

describe('letters', () => {
  it('the sent tab lists what I wrote (recipient, status, my text, delete only while sealed); a letter opens, deletes, and the box offers restore', async () => {
    let deleted = false;
    h.handler = route({
      'GET /v1/trees/me/letters': () => json({ letters: deleted ? [] : [{ id: 1, opened: true, body: 'Salom!', authorName: 'Dilnoza', hintLetter: 'D', createdAt: '2026-12-15T10:00:00Z' }] }),
      'GET /v1/letters/sent': () => json({ letters: [
        { id: 7, treeId: '11111111-1111-4111-8111-111111111111', recipientName: 'Madina', self: false, body: 'Yangi yil muborak', createdAt: '2026-12-15T10:00:00Z', opensAt: '2026-12-31T19:00:00Z', status: 'sealed', openedByOwner: false, canDelete: true },
        { id: 8, treeId: '11111111-1111-4111-8111-111111111111', recipientName: null, self: true, body: 'Menga', createdAt: '2026-12-15T10:00:00Z', opensAt: '2027-12-31T19:00:00Z', status: 'sealed', openedByOwner: false, canDelete: false },
        { id: 9, treeId: '11111111-1111-4111-8111-111111111111', recipientName: null, self: false, body: 'Ochilgan', createdAt: '2026-12-15T10:00:00Z', opensAt: '2026-12-16T10:00:00Z', status: 'opened', openedByOwner: true, canDelete: false },
      ] }),
      'DELETE /v1/letters/7': () => json({ deleted: true }),
      'DELETE /v1/letters/1': () => { deleted = true; return json({ deleted: true }); },
      'POST /v1/letters/1/restore': () => { deleted = false; return json({ restored: true }); },
    });
    const r = mount('/letters');
    fireEvent.click(await screen.findByRole('tab', { name: 'Yuborilgan' }));
    await screen.findByText('Yangi yil muborak');
    expect(screen.getByText('Madina')).toBeTruthy();
    expect(screen.getByText('Menga')).toBeTruthy();
    expect(screen.getByText(/egasi muddatdan oldin ochgan/)).toBeTruthy();   // a letter the owner opened early
    expect(screen.getAllByRole('button', { name: "O'chirish" })).toHaveLength(1);   // only the sealed, not-to-myself one can be deleted
    fireEvent.click(screen.getByRole('button', { name: "O'chirish" }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.path === '/v1/letters/7')).toBe(true));
    fireEvent.click(screen.getByRole('tab', { name: 'Kelgan' }));
    fireEvent.click(await screen.findByRole('link', { name: /Dilnoza/ }));
    await waitFor(() => expect(r.state.location.pathname).toBe('/letters/1'));
    fireEvent.click(await screen.findByRole('button', { name: "O'chirish" }));
    await waitFor(() => expect(r.state.location.pathname).toBe('/letters'));
    fireEvent.click(await screen.findByRole('button', { name: 'Qaytarish' }));
    await screen.findByText('Salom!');
    expect(calls.some((c) => c.method === 'DELETE' && c.path === '/v1/letters/1')).toBe(true);
    expect(calls.some((c) => c.method === 'POST' && c.path === '/v1/letters/1/restore')).toBe(true);
  });
  it('lists an open and a sealed letter; unlocking a sealed one posts to the API and reloads', async () => {
    let opened = false;
    h.handler = route({
      'GET /v1/trees/me/letters': () => json({ letters: [{ id: 1, opened: true, body: 'Salom!', authorName: 'Dilnoza', hintLetter: 'D', createdAt: 'x' }, opened ? { id: 2, opened: true, body: 'Ochildi', authorName: 'Jasur', hintLetter: 'J', createdAt: 'x' } : { id: 2, opened: false, hintLetter: 'J', hintWords: ['kitob', 'orzu'], createdAt: 'x' }] }),
      'POST /v1/letters/2/unlock': () => { opened = true; return json({ opened: true, charged: 3 }); },
    });
    mount('/letters');
    await screen.findByText('Salom!');
    expect(screen.getByText(/Yopiq maktub: J/)).toBeTruthy();
    expect(screen.getByText(/kitob · orzu/)).toBeTruthy();   // the words that have come out early
    fireEvent.click(screen.getByRole('button', { name: '3 ballga ochish' }));
    await screen.findByText('Ochildi');
    expect(calls.some((c) => c.method === 'POST' && c.path === '/v1/letters/2/unlock')).toBe(true);
  });
  it('an empty inbox says so; a failing API shows the error state with retry', async () => {
    h.handler = route({ 'GET /v1/trees/me/letters': () => json({ letters: [] }) });
    mount('/letters');
    await screen.findByText(/Hali maktub yo'q/);
    cleanup();
    h.handler = route({ 'GET /v1/trees/me/letters': () => json({ error: 'RATE_LIMITED' }, 429) });
    mount('/letters');
    await screen.findByRole('button', { name: 'Qayta urinish' }, { timeout: 5000 }); // a 5xx is retried twice first
  });
  it('writes a wish: send is disabled while empty, posts the trimmed text, then returns to the tree', async () => {
    h.handler = route({ 'POST /v1/trees/22222222-2222-4222-8222-222222222222/letters': () => json({ id: 1, createdAt: 'x' }, 201) });
    const r = mount('/letter/new/22222222-2222-4222-8222-222222222222');
    const send = await screen.findByRole('button', { name: 'Yuborish' });
    expect(send.hasAttribute('disabled')).toBe(true);
    fireEvent.change(screen.getByLabelText('Tilak matni'), { target: { value: '  Yangi yil muborak  ' } });
    fireEvent.click(send);
    await waitFor(() => expect(r.state.location.pathname).toBe('/g/22222222-2222-4222-8222-222222222222'));
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ body: 'Yangi yil muborak' });
  });
});

describe('money forms', () => {
  it('promo: posts the code and shows the new balance; a duplicate says so', async () => {
    let dup = false;
    h.handler = route({ 'POST /v1/me/promo': () => json({ balance: 12, duplicate: dup }), 'GET /v1/me/balance': () => json({ balance: 12 }) });
    mount('/promo');
    const apply = await screen.findByRole('button', { name: "Qo'llash" });
    expect(apply.hasAttribute('disabled')).toBe(true);
    fireEvent.change(screen.getByLabelText('Kodni kirit'), { target: { value: 'YANGIYIL' } });
    fireEvent.click(apply);
    await screen.findByText("Ball qo'shildi. Balans: 12");
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ code: 'YANGIYIL' });
    dup = true;
    fireEvent.change(screen.getByLabelText('Kodni kirit'), { target: { value: 'YANGIYIL' } });
    fireEvent.click(screen.getByRole('button', { name: "Qo'llash" }));
    await screen.findByText('Bu kod allaqachon ishlatilgan. Balans: 12');
  });
  it('send points: rejects 0, a non-numeric id and more than the daily limit; one idempotency key per form', async () => {
    h.handler = route({ 'POST /v1/me/transfers': () => json({ balance: 3, duplicate: false }) });
    mount('/send');
    const send = await screen.findByRole('button', { name: 'Yuborish' });
    const to = screen.getByLabelText('Qabul qiluvchining Telegram ID si'), amount = screen.getByLabelText('Ball soni');
    fireEvent.change(to, { target: { value: '42' } });
    for (const bad of ['0', '51', '']) { fireEvent.change(amount, { target: { value: bad } }); expect(send.hasAttribute('disabled')).toBe(true); }
    fireEvent.change(to, { target: { value: 'abc' } });
    expect((to as HTMLInputElement).value).toBe(''); // digits only
    fireEvent.change(to, { target: { value: '42' } });
    fireEvent.change(amount, { target: { value: '5' } });
    fireEvent.click(send);
    await screen.findByText('Yuborildi. Balans: 3');
    const body = calls.find((c) => c.method === 'POST')!.body as { toUserId: number; amount: number; key: string };
    expect(body).toMatchObject({ toUserId: 42, amount: 5 });
    expect(body.key).toMatch(/^send-/);
  });
  const PAYS = { payments: [{ id: 9, stars: 19, points: 5, requested: false, createdAt: '2026-12-15T10:00:00.000Z' }, { id: 8, stars: 35, points: 10, requested: true, createdAt: '2026-12-14T10:00:00.000Z' }], nextCursor: null };
  it('W1-4 refund: lists the own paid packs, the person picks one, the request names the payment id (no charge id) with the optional reason', async () => {
    h.handler = route({ 'GET /v1/me/payments': () => json(PAYS), 'POST /v1/me/refund-requests': () => json({ id: 1, status: 'requested' }, 201) });
    mount('/refund');
    const rows = await screen.findAllByRole('radio');
    expect(rows).toHaveLength(2);
    expect(screen.getByText(/5 ball, 19 ⭐/)).toBeTruthy();
    expect(screen.getByText("So'rov yuborilgan")).toBeTruthy();                    // the second one already has an open request
    expect(screen.queryByLabelText(/To'lov raqami/)).toBeNull();                    // nothing to type
    const send = screen.getByRole('button', { name: 'Yuborish' });
    expect(send.hasAttribute('disabled')).toBe(true);                               // nothing picked yet
    fireEvent.click(rows[0]!);
    fireEvent.change(screen.getByLabelText('Sabab (ixtiyoriy)'), { target: { value: 'xato' } });
    fireEvent.click(screen.getByRole('button', { name: 'Yuborish' }));
    await screen.findByText("So'rov yuborildi");
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ paymentId: 9, reason: 'xato' });
  });
  it('W1-4 refund: the reason field scrolls into view when the keyboard opens', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const scroll = vi.fn(); Element.prototype.scrollIntoView = scroll;
    h.handler = route({ 'GET /v1/me/payments': () => json(PAYS) });
    mount('/refund');
    fireEvent.focus(await screen.findByLabelText('Sabab (ixtiyoriy)'));
    await vi.advanceTimersByTimeAsync(400);
    expect(scroll).toHaveBeenCalledWith({ block: 'center', behavior: 'smooth' });
    vi.useRealTimers();
  });
  it('W1-5 refund: a second request for the same payment says so in plain words, not "already done"', async () => {
    h.handler = route({ 'GET /v1/me/payments': () => json(PAYS), 'POST /v1/me/refund-requests': () => json({ error: 'ALREADY_REQUESTED' }, 409) });
    mount('/refund');
    fireEvent.click((await screen.findAllByRole('radio'))[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Yuborish' }));
    await screen.findByText("Bu to'lov uchun qaytarish so'rovi allaqachon yuborilgan.");
    expect(screen.queryByText('Bu allaqachon bajarilgan.')).toBeNull();
  });
  it('W1-4 refund: nothing refundable shows an empty note; a failing list shows the retry state', async () => {
    h.handler = route({ 'GET /v1/me/payments': () => json({ payments: [], nextCursor: null }) });
    mount('/refund');
    await screen.findByText("Hozircha qaytariladigan xariding yo'q.");
    cleanup();
    h.handler = route({});
    mount('/refund');
    await screen.findByRole('button', { name: 'Qayta urinish' });
  });
  it('send points: the −/+ buttons and the quick amounts set the amount, stay inside 1..daily limit', async () => {
    h.handler = route({});
    mount('/send');
    const amount = await screen.findByLabelText('Ball soni') as HTMLInputElement;
    const minus = screen.getByRole('button', { name: 'Kamaytirish' }), plus = screen.getByRole('button', { name: 'Oshirish' });
    expect(minus.hasAttribute('disabled')).toBe(true);           // nothing below 1
    fireEvent.click(plus);
    expect(amount.value).toBe('1');
    fireEvent.click(screen.getByRole('button', { name: '20 ball' }));
    expect(amount.value).toBe('20');
    expect(screen.getByRole('button', { name: '20 ball' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(minus);
    expect(amount.value).toBe('19');
    fireEvent.click(screen.getByRole('button', { name: '50 ball' }));
    expect(plus.hasAttribute('disabled')).toBe(true);            // the daily limit is 50
  });
});

describe('tree settings', () => {
  it('renames through PATCH, and asks before deleting', async () => {
    h.handler = route({ 'GET /v1/trees/me': () => json(TREE), [`PATCH /v1/trees/${TREE.id}`]: () => json({ id: TREE.id, title: 'Yangi' }), [`DELETE /v1/trees/${TREE.id}`]: () => json({ deleted: true }) });
    const r = mount('/tree/settings');
    const save = await screen.findByRole('button', { name: 'Saqlash' });
    expect(save.hasAttribute('disabled')).toBe(true); // unchanged
    fireEvent.change(screen.getByLabelText('Archa nomi'), { target: { value: 'Yangi' } });
    fireEvent.click(save);
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ title: 'Yangi' }));
    fireEvent.click(screen.getByRole('button', { name: "Archani o'chirish" }));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false); // not yet: the sheet asks first
    expect((await screen.findByRole('alert')).textContent).toMatch(new RegExp(`Diqqat: ${TREE.guessCount} ta shar`)); // the data-loss warning names what is lost
    fireEvent.click(await screen.findByRole('button', { name: "Ha, o'chirish" }));
    await waitFor(() => expect(r.state.location.pathname).toBe('/home'));
  });
  it('closing the delete sheet deletes nothing', async () => {
    h.handler = route({ 'GET /v1/trees/me': () => json(TREE), [`DELETE /v1/trees/${TREE.id}`]: () => json({ deleted: true }) });
    const r = mount('/tree/settings');
    fireEvent.click(await screen.findByRole('button', { name: "Archani o'chirish" }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Bekor qilish' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    expect(r.state.location.pathname).toBe('/tree/settings');
  });
  it('visibility goes through the adapter route; a server without it says so instead of pretending', async () => {
    h.handler = route({ 'GET /v1/trees/me': () => json(TREE) });
    const fetchMock = vi.fn(async () => json({ error: 'NOT_FOUND' }, 404));
    vi.stubGlobal('fetch', fetchMock);
    mount('/tree/settings');
    fireEvent.click(await screen.findByRole('radio', { name: /Yashirin: havolasi borlar/ }));
    await screen.findByText('Bu sozlama serverda hali yoqilmagan.');
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain(`/v1/trees/${TREE.id}/visibility`);
    expect(JSON.parse(String(init.body))).toEqual({ visibility: 'unlisted' });
  });
});

describe('AI studio', () => {
  it('a poem job sends the language and one idempotency key, then opens the job', async () => {
    h.handler = route({ 'GET /v1/jobs/availability': () => json({ kinds: { poem: true, ai_image: true, ai_video: true, greeting_video: true } }), 'POST /v1/jobs': () => json({ jobId: 'j1', created: true, charged: 0 }, 202),'GET /v1/jobs/j1': () => json({ id: 'j1', kind: 'poem', state: 'done', createdAt: 'x', finishedAt: 'y', text: 'Archa yonadi', hasFile: false, refunded: false }) });
    const r = mount('/ai/new/poem');
    fireEvent.change(await screen.findByLabelText('Nima yaratamiz?'), { target: { value: 'archa haqida' } });
    fireEvent.click(screen.getByRole('button', { name: 'Yaratish' }));
    await waitFor(() => expect(r.state.location.pathname).toBe('/ai/job/j1'));
    // decision 94: the chips start preselected, so their tags follow the text (the text itself is unchanged)
    expect(calls.find((c) => c.method === 'POST')!.body).toMatchObject({ kind: 'poem', params: { prompt: expect.stringMatching(/^archa haqida\n\(/), language: 'uz' } });
    expect((calls.find((c) => c.method === 'POST')!.body as { idempotencyKey: string }).idempotencyKey).toMatch(/^job-/);
    await screen.findByText('Archa yonadi');
    expect(JSON.parse(localStorage.getItem('archajon.jobs')!)).toEqual(['j1']);
  });
  it('a failed job says the points came back', async () => {
    h.handler = route({ 'GET /v1/jobs/j2': () => json({ id: 'j2', kind: 'ai_image', state: 'failed', createdAt: 'x', finishedAt: 'y', text: null, hasFile: false, refunded: true }) });
    mount('/ai/job/j2');
    await screen.findByText("Yaratib bo'lmadi. Sarflangan ballar qaytarildi.");
  });
  it('not enough points: the API error becomes the shared text', async () => {
    h.handler = route({ 'GET /v1/jobs/availability': () => json({ kinds: { poem: true, ai_image: true, ai_video: true, greeting_video: true } }), 'POST /v1/jobs': () => json({ error: 'INSUFFICIENT_POINTS' }, 409) });
    mount('/ai/new/image');
    fireEvent.change(await screen.findByLabelText('Nima yaratamiz?'), { target: { value: 'archa' } });
    fireEvent.click(screen.getByRole('button', { name: 'Yaratish' }));
    await screen.findByRole('button', { name: 'Qayta urinish' });
  });
});

describe('region and data', () => {
  it('region: picking one and pressing Tayyor PUTs it to /v1/me (the time zone is sent only when changed)', async () => {
    h.handler = route({ 'GET /v1/me': () => json({ id: 7, firstName: 'A', username: null, region: null, languageCode: 'uz', timezone: 'Asia/Tashkent', hasTree: false }), 'PUT /v1/me': () => json({ region: 'samarqand', languageCode: 'uz' }) });
    const r = mount('/region');
    fireEvent.click(await screen.findByRole('radio', { name: 'Samarqand' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tayyor' }));
    await waitFor(() => expect(r.state.location.pathname).toBe('/profile'));
    expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ region: 'samarqand' });
  });
  it('ARCHA.57 G7: "Boshqa" clears the saved region (PUT region null); with no saved region it sends nothing', async () => {
    h.handler = route({ 'GET /v1/me': () => json({ id: 7, firstName: 'A', username: null, region: 'buxoro', languageCode: 'uz', timezone: 'Asia/Tashkent', hasTree: false }), 'PUT /v1/me': () => json({ region: null, languageCode: 'uz' }) });
    const r = mount('/region');
    fireEvent.click(await screen.findByRole('radio', { name: 'Boshqa' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tayyor' }));
    await waitFor(() => expect(r.state.location.pathname).toBe('/profile'));
    expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ region: null });
  });
  it('decision 93: the region page shows the pick-first hint next to a disabled Tayyor, the new subtitle and search placeholder', async () => {
    h.handler = route({ 'GET /v1/me': () => json({ id: 7, firstName: 'A', username: null, region: null, languageCode: 'uz', timezone: 'Asia/Tashkent', hasTree: false }) });
    mount('/region');
    expect(await screen.findByText('Viloyat reytingida qatnashish va yarim tunni to\'g\'ri hisoblash uchun.')).toBeTruthy();
    expect(screen.getByPlaceholderText('Davlat yoki viloyatni qidir')).toBeTruthy();
    expect(screen.getByText('Davom etish uchun viloyatingni tanla.')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Boshqa' }));
    expect(screen.queryByText('Davom etish uchun viloyatingni tanla.')).toBeNull();
  });
  it('Tayyor stays disabled in Uzbekistan until a region or "Boshqa" is chosen (owner decision 86)', async () => {
    h.handler = route({ 'GET /v1/me': () => json({ id: 7, firstName: 'A', username: null, region: null, languageCode: 'uz', timezone: 'Asia/Tashkent', hasTree: false }) });
    mount('/region');
    expect((await screen.findByRole('button', { name: 'Tayyor' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'Boshqa' }));
    expect((screen.getByRole('button', { name: 'Tayyor' }) as HTMLButtonElement).disabled).toBe(false);
  });
  it('the region list sits under the country list, the time zone row comes last, and the labels are short', async () => {
    h.handler = route({ 'GET /v1/me': () => json({ id: 7, firstName: 'A', username: null, region: null, languageCode: 'uz', timezone: 'Asia/Tashkent', hasTree: false }) });
    mount('/region');
    const country = await screen.findByRole('radio', { name: /zbekiston/ });
    const first = screen.getByRole('radio', { name: 'Toshkent shahri' });
    const zone = document.querySelector('[data-name="region.zone-panel"]')!;
    expect(country.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(first.compareDocumentPosition(zone) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Namangan' })).toBeTruthy();
    expect(screen.queryByText('Namangan viloyati')).toBeNull();
  });
  it('region: a foreign country hides the Uzbek region list and sends nothing', async () => {
    h.handler = route({ 'GET /v1/me': () => json({ id: 7, firstName: 'A', username: null, region: null, languageCode: 'uz', timezone: 'Asia/Tashkent', hasTree: false }) });
    const r = mount('/region');
    fireEvent.click(await screen.findByRole('radio', { name: /Qozog/ }));
    expect(screen.queryByRole('radio', { name: 'Samarqand' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Tayyor' }));
    await waitFor(() => expect(r.state.location.pathname).toBe('/profile'));
    expect(calls.find((c) => c.method === 'PUT')).toBeUndefined();
  });
  it('account deletion is two steps (ask, confirm) and a pending one can be cancelled', async () => {
    let pending = false;
    h.handler = route({
      'GET /v1/me/export': () => json({ exports: [] }),
      'GET /v1/me/deletion': () => json(pending ? { id: 1, status: 'pending', requestedAt: 'x', graceUntil: '2027-01-14T00:00:00Z' } : { status: 'none' }),
      'POST /v1/me/deletion': () => { pending = true; return json({ id: 1, status: 'pending', graceUntil: '2027-01-14T00:00:00Z' }, 202); },
      'DELETE /v1/me/deletion': () => { pending = false; return json({ cancelled: true }); },
    });
    mount('/data');
    fireEvent.click(await screen.findByRole('button', { name: "Hisobni o'chirish" }));
    expect(calls.some((c) => c.method === 'POST' && c.path === '/v1/me/deletion')).toBe(false);
    fireEvent.click(await screen.findByRole('button', { name: "O'chirish so'rovini yuborish" }));
    await screen.findByText(/O'chirish so'raldi/);
    fireEvent.click(screen.getByRole('button', { name: 'Bekor qilish' }));
    await screen.findByRole('button', { name: "Hisobni o'chirish" });
  });
});

describe('transaction history', () => {
  const tx = (id: number, delta: number, reason: string, chargeId: string | null = null) => ({ id, delta, balanceAfter: 10, reason, chargeId, createdAt: '2026-12-15T10:00:00.000Z' });
  const page = (req: Request, pages: Record<string, unknown>) => json(pages[new URL(req.url).searchParams.get('cursor') ?? 'first']);
  it('shows points and Stars of a pack, only a short payment reference, and loads the next page by cursor', async () => {
    const seen: (string | null)[] = [];
    h.handler = (req) => { seen.push(new URL(req.url).searchParams.get('cursor')); return page(req, {
      first: { transactions: [tx(30, 25, 'purchase_pack', 'ch_ABCDEFGHIJ123456'), tx(29, -3, 'spend_ai_image')], nextCursor: 29 },
      29: { transactions: [tx(28, 5, 'referral')], nextCursor: null } }); };
    mount('/transactions');
    await screen.findByText('+25 ball');
    expect(screen.getByText('82 ⭐')).toBeTruthy();                 // pack_25 costs 82 Stars
    expect(screen.getByText('To\'lov №123456')).toBeTruthy();       // last 6 characters only
    expect(document.body.textContent).not.toContain('ABCDEFGHIJ');   // never the full charge id
    expect(screen.getByText('−3 ball')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: "Yana ko'rsatish" }));
    await screen.findByText("Do'st taklifi");
    expect(seen).toEqual([null, '29']);
    expect(screen.queryByRole('button', { name: "Yana ko'rsatish" })).toBeNull(); // last page: nothing more to load
  });
  it('filter chips: incoming and outgoing rows are split by the sign of the delta; a filter with no rows says so', async () => {
    h.handler = () => json({ transactions: [tx(30, 25, 'purchase_pack'), tx(29, -3, 'spend_ai_image')], nextCursor: null });
    mount('/transactions');
    await screen.findByText('+25 ball');
    fireEvent.click(screen.getByRole('button', { name: 'Chiqim' }));
    expect(screen.queryByText('+25 ball')).toBeNull();
    expect(screen.getByText('−3 ball')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Chiqim' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Kirim' }));
    expect(screen.queryByText('−3 ball')).toBeNull();
    expect(screen.getByText('+25 ball')).toBeTruthy();
    h.handler = () => json({ transactions: [tx(30, 25, 'purchase_pack')], nextCursor: null });
    cleanup();
    mount('/transactions');
    await screen.findByText('+25 ball');
    fireEvent.click(screen.getByRole('button', { name: 'Chiqim' }));
    await screen.findByText("Bu filtrda harakat yo'q");
  });
  it('an empty history says so', async () => {
    h.handler = () => json({ transactions: [], nextCursor: null });
    mount('/transactions');
    await screen.findByText("Hali harakat yo'q");
  });
  it('a failing first page shows the error state and retry loads it', async () => {
    let fail = true;
    h.handler = () => (fail ? json({ error: 'RATE_LIMITED' }, 429) : json({ transactions: [tx(1, 5, 'signup_bonus')], nextCursor: null }));
    mount('/transactions');
    const retry = await screen.findByRole('button', { name: 'Qayta urinish' });
    fail = false;
    fireEvent.click(retry);
    await screen.findByText('Xush kelibsan bonusi');
  });
  it('a failing next page keeps the rows and offers a retry', async () => {
    let fail = true;
    h.handler = (req) => (new URL(req.url).searchParams.get('cursor') && fail ? json({ error: 'RATE_LIMITED' }, 429) : page(req, { first: { transactions: [tx(2, 5, 'promo_redeem')], nextCursor: 1 }, 1: { transactions: [tx(1, 5, 'signup_bonus')], nextCursor: null } }));
    mount('/transactions');
    fireEvent.click(await screen.findByRole('button', { name: "Yana ko'rsatish" }));
    await screen.findByRole('alert');
    expect(screen.getByText('Promokod')).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Qayta urinish' }));
    await screen.findByText('Xush kelibsan bonusi');
  });
  it('an unknown reason falls back to "Boshqa"; short ref and Stars helpers', async () => {
    h.handler = () => json({ transactions: [tx(1, 2, 'something_new')], nextCursor: null });
    mount('/transactions');
    await screen.findByText('Boshqa');
    expect(shortRef('abcdef123456')).toBe('123456');
    expect(shortRef('abc')).toBe('abc');
    expect(packStars('purchase_pack', 5)).toBe(19);
    expect(packStars('purchase_pack', 7)).toBeUndefined();
    expect(packStars('referral', 5)).toBeUndefined();
  });
});

describe('owner deletes and restores a guess (W5)', () => {
  const GID = 41;
  const TREE_OWN = { ...TREE, ornaments: [{ id: GID, displayName: 'Dilnoza', hidden: false, score: 8, slot: 0 }, { displayName: 'Jasur', hidden: false, score: 5, slot: 1 }] };
  const open = async (name: string) => { mount('/home'); fireEvent.click(await screen.findByRole('button', { name: new RegExp(name) })); await screen.findByRole('dialog'); };
  const REMOVED = "Dilnoza ning shari o'chirildi";

  it('asks first (nothing is sent), deletes with the confirm, offers Restore, and restores', async () => {
    let gone = false;
    h.handler = route({
      'GET /v1/trees/me': () => json(gone ? { ...TREE_OWN, ornaments: TREE_OWN.ornaments.slice(1) } : TREE_OWN),
      [`DELETE /v1/guesses/${GID}`]: () => { gone = true; return json({ deleted: true }); },
      [`POST /v1/guesses/${GID}/restore`]: () => { gone = false; return json({ restored: true }); },
    });
    await open('Dilnoza');
    fireEvent.click(screen.getByRole('button', { name: "Sharni o'chirish" }));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);          // the confirm step comes first
    fireEvent.click(screen.getByRole('button', { name: 'Bekor qilish' }));
    expect(screen.getByRole('button', { name: "Sharni o'chirish" })).toBeTruthy();   // cancel goes back, still nothing sent
    fireEvent.click(screen.getByRole('button', { name: "Sharni o'chirish" }));
    fireEvent.click(screen.getByRole('button', { name: 'Tasdiqlash' }));
    await screen.findByText(REMOVED);
    expect(calls.filter((c) => c.method === 'DELETE').map((c) => c.path)).toEqual([`/v1/guesses/${GID}`]);
    await waitFor(() => expect(screen.queryByRole('button', { name: /Dilnoza/ })).toBeNull());   // the bauble left the list
    fireEvent.click(screen.getByRole('button', { name: 'Qaytarish' }));
    await waitFor(() => expect(screen.queryByText(REMOVED)).toBeNull());
    await screen.findByRole('button', { name: /Dilnoza/ });
    expect(calls.some((c) => c.method === 'POST' && c.path === `/v1/guesses/${GID}/restore`)).toBe(true);
  });

  it('a guess without an id (another person\'s tree or a stranger) has no delete button', async () => {
    h.handler = route({ 'GET /v1/trees/me': () => json(TREE_OWN) });
    await open('Jasur');
    expect(screen.queryByRole('button', { name: "Sharni o'chirish" })).toBeNull();
  });

  it('a delete that fails says why and keeps the sheet, so the person can retry', async () => {
    h.handler = route({ 'GET /v1/trees/me': () => json(TREE_OWN), [`DELETE /v1/guesses/${GID}`]: () => json({ error: 'FORBIDDEN' }, 403) });
    await open('Dilnoza');
    fireEvent.click(screen.getByRole('button', { name: "Sharni o'chirish" }));
    fireEvent.click(screen.getByRole('button', { name: 'Tasdiqlash' }));
    await screen.findByText("Bu amalni bajarishga ruxsating yo'q.");
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.queryByText(REMOVED)).toBeNull();
  });

  it.each([['RESTORE_EXPIRED', 410, 'Muddati tugagan.', false], ['RESTORE_CONFLICT', 409, "Hozir bu amalni bajarib bo'lmaydi.", true], ['RATE_LIMITED', 429, 'So\'rovlar juda tez-tez yuborilyapti. Birozdan keyin urinib ko\'r.', true]] as const)(
    'restore error %s shows its text; an expired one drops the Restore button, the others keep it for a retry', async (code, status, text, keeps) => {
      h.handler = route({ 'GET /v1/trees/me': () => json(TREE_OWN), [`DELETE /v1/guesses/${GID}`]: () => json({ deleted: true }), [`POST /v1/guesses/${GID}/restore`]: () => json({ error: code }, status) });
      await open('Dilnoza');
      fireEvent.click(screen.getByRole('button', { name: "Sharni o'chirish" }));
      fireEvent.click(screen.getByRole('button', { name: 'Tasdiqlash' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Qaytarish' }));
      await screen.findByText(text);
      await waitFor(() => expect(!!screen.queryByText(REMOVED)).toBe(keeps));
    });
});

describe('report the result of an AI job (W5)', () => {
  const JOB = { id: 'j1', kind: 'poem', state: 'done', createdAt: 'x', finishedAt: 'y', text: 'Archa yonadi', hasFile: false, refunded: false };
  const openSheet = async () => { mount('/ai/job/j1'); fireEvent.click(await screen.findByRole('button', { name: 'Shikoyat qilish' })); await screen.findByRole('dialog'); };

  it('needs a reason, then posts the job report with the language and the trimmed comment', async () => {
    h.handler = route({ 'GET /v1/jobs/j1': () => json(JOB), 'POST /v1/content-reports': () => json({ id: 3, created: true }, 201) });
    await openSheet();
    const send = screen.getByRole('button', { name: 'Yuborish' });
    expect(send.hasAttribute('disabled')).toBe(true);                       // no reason yet
    fireEvent.click(screen.getByRole('radio', { name: 'Haqoratli yoki nomaqbul' }));
    fireEvent.change(screen.getByLabelText('Izoh (ixtiyoriy)'), { target: { value: '  yomon so\'z  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Yuborish' }));
    await screen.findByText('Shikoyat yuborildi');
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ targetKind: 'job', jobId: 'j1', lang: 'uz', reason: 'offensive', comment: "yomon so'z" });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('an API error is shown in the sheet and the person can try again; a running or failed job has no Report button', async () => {
    let fail = true;
    h.handler = route({ 'GET /v1/jobs/j1': () => json(JOB), 'POST /v1/content-reports': () => (fail ? json({ error: 'NOT_FOUND' }, 404) : json({ id: 3, created: false }, 201)) });
    await openSheet();
    fireEvent.click(screen.getByRole('radio', { name: 'Boshqa' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yuborish' }));
    await screen.findByText('Topilmadi.');
    expect(screen.getByRole('dialog')).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Yuborish' }));
    await screen.findByText('Shikoyat yuborildi');
    expect((calls.find((c) => c.method === 'POST')!.body as { comment?: string }).comment).toBeUndefined();   // empty comment is not sent
    cleanup();
    h.handler = route({ 'GET /v1/jobs/j1': () => json({ ...JOB, state: 'running', text: null }) });
    mount('/ai/job/j1');
    await screen.findByRole('heading');
    expect(screen.queryByRole('button', { name: 'Shikoyat qilish' })).toBeNull();
  });
});
