// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../ui/Toast.tsx';

type Handler = (req: Request) => Response | Promise<Response>;
const h = vi.hoisted(() => ({ handler: null as unknown as (req: Request) => Response | Promise<Response>, launch: { startParam: null as string | null }, pay: vi.fn() }));
vi.mock('../api/index.ts', async () => {
  const { createApi } = await import('../api/client.ts');
  return { api: createApi({ baseUrl: 'http://api.test', getToken: () => 't', fetch: ((r: Request) => Promise.resolve(h.handler(r))) as unknown as typeof fetch }) };
});
vi.mock('../boot.tsx', () => ({ useBoot: () => ({ boot: { status: 'ready' }, retry: () => {}, launch: h.launch }) }));
vi.mock('./share.ts', async (orig) => ({ ...(await orig<typeof import('./share.ts')>()), payInvoice: h.pay }));

const { I18nProvider } = await import('../i18n/index.tsx');
const { Create } = await import('../screens/Create.tsx');
const { Guess } = await import('../screens/Guess.tsx');
const { Store } = await import('../screens/Store.tsx');
const { Home, resetDeepLink } = await import('../screens/Home.tsx');
const { Board } = await import('../screens/Board.tsx');

const ID = '11111111-1111-4111-8111-111111111111';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const bank = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, body: `Savol ${i + 1}?`, options: ['a', 'b', 'c', 'd'] }));
const calls: { method: string; path: string; body: unknown }[] = [];
const route = (table: Record<string, () => Response | Promise<Response>>): Handler => async (req) => {
  const path = new URL(req.url).pathname;
  calls.push({ method: req.method, path, body: req.method === 'GET' ? null : await req.clone().json() });
  const f = table[`${req.method} ${path}`];
  return f ? f() : json({ error: 'NOT_FOUND' }, 404);
};

function mount(initial: string) {
  const router = createMemoryRouter([
    { path: '/create', element: <Create /> }, { path: '/g/:id', element: <Guess /> }, { path: '/store', element: <Store /> },
    { path: '/home', element: <Home /> }, { path: '/board', element: <Board /> }, { path: '/letters', element: <div>letters-screen</div> },
  ], { initialEntries: [initial] });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><I18nProvider><ToastProvider><RouterProvider router={router} /></ToastProvider></I18nProvider></QueryClientProvider>);
  return router;
}
beforeEach(() => { localStorage.clear(); localStorage.setItem('archajon.lang', 'uz'); calls.length = 0; h.launch.startParam = null; resetDeepLink(); h.pay.mockReset(); });
afterEach(cleanup);
const click = (name: string | RegExp, role = 'button') => fireEvent.click(screen.getByRole(role, { name }));
const answerAndNext = async (n: number) => { await screen.findByRole('heading', { name: `Savol ${n} / 10` }); click('a', 'radio'); click('Keyingi'); };

describe('A2 create-tree flow', () => {
  it('picks a topic, loads 10 questions, resumes at the same question after a reload, then creates the tree', async () => {
    h.handler = route({ 'GET /v1/questions': () => json({ questions: bank }), 'POST /v1/trees': () => json({ id: ID }, 201), 'GET /v1/trees/me': () => json({ error: 'NOT_FOUND' }, 404) });
    mount('/create');
    click("Do'stlar");
    await answerAndNext(1);
    await screen.findByRole('heading', { name: 'Savol 2 / 10' });
    expect(calls.find((c) => c.path === '/v1/questions')).toBeTruthy();
    cleanup(); // the Mini App is closed and reopened
    const router = mount('/create');
    await screen.findByRole('heading', { name: 'Savol 2 / 10' });
    expect(screen.getByRole('button', { name: 'Keyingi' }).hasAttribute('disabled')).toBe(true); // nothing picked on question 2 yet
    for (let n = 2; n <= 10; n++) await answerAndNext(n);
    await screen.findByRole('heading', { name: 'Archangga nom ber' });
    const submit = screen.getByRole('button', { name: 'Archani yaratish' });
    expect(submit.hasAttribute('disabled')).toBe(true); // a title is required
    fireEvent.change(screen.getByLabelText('Archa nomi'), { target: { value: 'Anvarning archasi' } });
    fireEvent.click(submit);
    await waitFor(() => expect(router.state.location.pathname).toBe('/home'));
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ title: 'Anvarning archasi', topic: 'friends', questions: bank.map((q) => ({ questionId: q.id, correct: 0 })) });
    expect(localStorage.getItem('archajon.draft')).toBeNull();
  });
  it('shows maintenance when the question bank cannot serve 10 questions, and offers a retry', async () => {
    h.handler = route({ 'GET /v1/questions': () => json({ questions: bank.slice(0, 3) }) });
    mount('/create');
    click("Do'stlar");
    await screen.findByRole('heading', { name: 'Texnik ishlar' });
    expect(screen.getByRole('button', { name: 'Qayta urinish' })).toBeTruthy();
  });
});

describe('A3 guess flow (friend deep link)', () => {
  const table = (extra: Record<string, () => Response> = {}) => route({
    [`GET /v1/trees/${ID}`]: () => json({ id: ID, title: 'Anvarning archasi', topic: 'friends', level: 'plain', ownerName: 'Anvar', isOwner: false, guessCount: 0, ornaments: [] }),
    [`GET /v1/trees/${ID}/quiz`]: () => json({ treeId: ID, title: 'x', alreadyGuessed: false, questions: [...bank].reverse().map((q) => ({ position: q.id - 1, ...q })) }),
    'GET /v1/me': () => json({ id: 7, firstName: 'Dilnoza', username: null, region: null, languageCode: 'uz', hasTree: false }),
    [`POST /v1/trees/${ID}/guess`]: () => json({ score: 7, correctAnswers: [], level: 'plain', guessCount: 1 }, 201),
    ...extra,
  });
  it('greets by owner, asks 10 questions in position order, hangs a bauble with the name hidden', async () => {
    h.handler = table();
    mount(`/g/${ID}`);
    await screen.findByRole('heading', { name: 'Anvarning archasiga xush kelibsiz!' });
    click('Boshlash');
    await screen.findByRole('heading', { name: 'Savol 1 / 10' });
    expect(screen.getByRole('heading', { name: 'Savol 1?' })).toBeTruthy(); // position 0 first although the API listed it last
    for (let n = 1; n <= 10; n++) await answerAndNext(n);
    const name = await screen.findByLabelText('Shar ustidagi ismingiz') as HTMLInputElement;
    expect(name.value).toBe('Dilnoza'); // prefilled from the Telegram profile
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ismimni yashirish' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sharimni osish' }));
    await screen.findByRole('heading', { name: 'Natija: 7 / 10' });
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ answers: Array(10).fill(0), displayName: 'Anonim' });
  });
  it('result: level chip, one review row per question marking the wrong ones, wish and gift actions', async () => {
    h.handler = table({ [`POST /v1/trees/${ID}/guess`]: () => json({ score: 9, correctAnswers: [0, 0, 0, 0, 0, 0, 0, 0, 0, 3], level: 'silver', guessCount: 3 }, 201) });
    mount(`/g/${ID}`);
    await screen.findByRole('heading', { name: 'Anvarning archasiga xush kelibsiz!' });
    click('Boshlash');
    for (let n = 1; n <= 10; n++) await answerAndNext(n);
    await screen.findByLabelText('Shar ustidagi ismingiz');
    fireEvent.click(screen.getByRole('button', { name: 'Sharimni osish' }));
    await screen.findByRole('heading', { name: 'Natija: 9 / 10' });
    expect(screen.getByText('Archa darajasi: Kumush')).toBeTruthy();
    expect(screen.getAllByText(/^Sizniki: A\./)).toHaveLength(10);
    expect(screen.getAllByText(/To'g'ri javob: /)).toHaveLength(1); // only question 10 was wrong (answered A, right is D)
    expect(screen.getByRole('button', { name: 'Tilak yozish' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Egasiga sovg\'a' })).toBeTruthy();
  });
  it('says so when the friend already hung a bauble, and maps an API error to the shared text', async () => {
    h.handler = table({ [`GET /v1/trees/${ID}/quiz`]: () => json({ treeId: ID, title: 'x', alreadyGuessed: true, questions: [] }) });
    mount(`/g/${ID}`);
    await screen.findByText(/allaqachon shar osgansiz/);
    cleanup();
    h.handler = table({ [`GET /v1/trees/${ID}`]: () => json({ error: 'NOT_FOUND' }, 404) });
    mount(`/g/${ID}`);
    await screen.findByRole('heading', { name: 'Archa topilmadi' });
  });
  it('rejects a malformed tree id without calling the API', async () => {
    h.handler = table();
    mount('/g/not-a-uuid');
    await screen.findByText('Topilmadi.');
    expect(calls).toHaveLength(0);
  });
});

describe('store (Stars)', () => {
  it('buys a pack through the API invoice and shows the new balance only after payment', async () => {
    let balance = 5;
    h.handler = route({ 'GET /v1/me/balance': () => json({ balance }), 'POST /v1/invoices': () => json({ invoiceId: 'i1', link: 'https://t.me/$abc', stars: 19, expiresAt: 'x' }, 201) });
    h.pay.mockImplementation(async () => { balance = 10; return 'paid'; });
    mount('/store');
    await screen.findByText('5 ball', { selector: 'p' });
    fireEvent.click(screen.getByRole('button', { name: /Sotib olish: 5 ball/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^To'lash:/ }));
    await screen.findByText("To'lov qabul qilindi");
    await screen.findByText('10 ball', { selector: 'p' });
    expect(h.pay).toHaveBeenCalledWith('https://t.me/$abc');
    expect(calls.find((c) => c.path === '/v1/invoices')!.body).toEqual({ itemId: 'pack_5' });
  });
  it('a cancelled payment leaves the balance alone and says so', async () => {
    h.handler = route({ 'GET /v1/me/balance': () => json({ balance: 5 }), 'POST /v1/invoices': () => json({ invoiceId: 'i1', link: 'l', stars: 19, expiresAt: 'x' }, 201) });
    h.pay.mockResolvedValue('cancelled');
    mount('/store');
    await screen.findByText('5 ball', { selector: 'p' });
    fireEvent.click(screen.getByRole('button', { name: /Sotib olish: 10 ball/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^To'lash:/ }));
    await screen.findByText("To'lov bekor qilindi");
    expect(calls.filter((c) => c.path === '/v1/me/balance')).toHaveLength(1);
  });
  it('W1-3: while Telegram opens the invoice the button shows a spinner and is disabled; a second tap creates no second invoice', async () => {
    h.handler = route({ 'GET /v1/me/balance': () => json({ balance: 5 }), 'POST /v1/invoices': () => json({ invoiceId: 'i1', link: 'l', stars: 19, expiresAt: 'x' }, 201) });
    let finish!: (r: string) => void;
    h.pay.mockImplementation(() => new Promise((res) => { finish = res; }));
    calls.length = 0;
    mount('/store');
    await screen.findByText('5 ball', { selector: 'p' });
    fireEvent.click(screen.getByRole('button', { name: /Sotib olish: 5 ball/ }));
    const pay = await screen.findByRole('button', { name: /^To'lash:/ });
    fireEvent.click(pay);
    await waitFor(() => expect((screen.getByRole('button', { name: /^To'lash:/ }) as HTMLButtonElement).disabled).toBe(true));
    expect(screen.getByTestId('spinner')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^To'lash:/ }).getAttribute('aria-busy')).toBe('true');
    fireEvent.click(pay); fireEvent.click(pay);
    finish('cancelled');
    await screen.findByText("To'lov bekor qilindi");
    expect(calls.filter((c) => c.path === '/v1/invoices')).toHaveLength(1);
    expect(h.pay).toHaveBeenCalledTimes(1);
  });
  it('an invoice the API refuses shows the failure text, not a crash', async () => {
    h.handler = route({ 'GET /v1/me/balance': () => json({ balance: 5 }), 'POST /v1/invoices': () => json({ error: 'RATE_LIMITED' }, 429) });
    mount('/store');
    await screen.findByText('5 ball', { selector: 'p' });
    fireEvent.click(screen.getByRole('button', { name: /Sotib olish: 5 ball/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^To'lash:/ }));
    await screen.findByText("To'lov amalga oshmadi");
    expect(h.pay).not.toHaveBeenCalled();
  });
});

describe('home, profile and states', () => {
  const none = () => json({ error: 'NOT_FOUND' }, 404);
  it('opens the guess flow once for a friend link, ignoring a garbage start param', async () => {
    h.handler = route({ 'GET /v1/trees/me': none });
    h.launch.startParam = 'ref_x';
    mount('/home');
    await screen.findByText('Sening archang hali yo\'q');
    cleanup();
    h.launch.startParam = `tree_${ID}`;
    h.handler = route({ 'GET /v1/trees/me': none, [`GET /v1/trees/${ID}`]: () => json({ error: 'NOT_FOUND' }, 404) });
    const router = mount('/home');
    await waitFor(() => expect(router.state.location.pathname).toBe(`/g/${ID}`));
  });
  it('W2: the wish-opening push button (startapp=letters) opens the wishes once per app start', async () => {
    h.handler = route({ 'GET /v1/trees/me': none });
    h.launch.startParam = 'letters';
    const router = mount('/home');
    await waitFor(() => expect(router.state.location.pathname).toBe('/letters'));
    router.navigate('/home');
    await screen.findByText('Sening archang hali yo\'q');
    expect(router.state.location.pathname).toBe('/home');   // not again on the next visit
  });
  it('ARCHA.57: the "My points" button of /start (startapp=wallet) opens the wallet', async () => {
    h.handler = route({ 'GET /v1/trees/me': none });
    h.launch.startParam = 'wallet';
    const router = mount('/home');
    await waitFor(() => expect(router.state.location.pathname).toBe('/wallet'));
  });
  it('an owner without guesses sees the empty state; with guesses sees them best first', async () => {
    const tree = { id: ID, title: 'Archam', topic: 'friends', level: 'plain', ownerName: 'Anvar', isOwner: true, guessCount: 0, ornaments: [] as { displayName: string; score: number; slot: number }[] };
    h.handler = route({ 'GET /v1/trees/me': () => json(tree) });
    mount('/home');
    await screen.findByText(/Hali hech kim topmagan/);
    cleanup();
    tree.ornaments = [{ displayName: 'Past', score: 2, slot: 0 }, { displayName: 'Yuqori', score: 9, slot: 1 }];
    mount('/home');
    await screen.findByText('Yuqori · 9');
    const items = screen.getAllByRole('listitem').map((l) => l.textContent);
    expect(items.indexOf('Yuqori · 9')).toBeLessThan(items.indexOf('Past · 2'));
  });
  it('maintenance (503) and offline (network down) have their own screens', { timeout: 10_000 }, async () => {
    h.handler = route({ 'GET /v1/trees/me': () => json({ error: 'INTERNAL' }, 503) });
    mount('/home');
    await screen.findByRole('heading', { name: 'Texnik ishlar' });
    cleanup();
    h.handler = () => { throw new TypeError('Failed to fetch'); };
    mount('/home');
    await screen.findByRole('heading', { name: "Internet yo'q" }, { timeout: 6000 }); // the query retries a dead network twice first
  });
  it('leaderboard: switches category, marks my row, and has an empty state', async () => {
    h.handler = route({ 'GET /v1/leaderboard': () => json({ category: 'points', period: 'today', computedAt: null, entries: [{ rank: 1, treeId: ID, title: 'Archam', level: 'plain', ownerName: 'Anvar', guessCount: 4, isMe: true }] }) });
    mount('/board');
    await screen.findByText('4 ta shar');
    expect(screen.getByText(/· Siz/)).toBeTruthy();
    expect(screen.queryByTestId('my-rank')).toBeNull(); // an answer without `me` shows no panel
    h.handler = route({ 'GET /v1/leaderboard': () => json({ category: 'friends', period: 'today', computedAt: null, entries: [] }) });
    fireEvent.click(screen.getByRole('radio', { name: "Do'stlar" }));
    await screen.findByText("Reyting hali bo'sh");
  });
});

describe('leaderboard: period x category and "Your rank"', () => {
  const entry = (o: object = {}) => ({ rank: 1, treeId: ID, title: 'Archam', level: 'plain', ownerName: 'Dilnoza', guessCount: 4, isMe: false, ...o });
  const me = (o: object = {}) => ({ rank: 12, score: 3, treeId: '22222222-2222-4222-8222-222222222222', title: 'Mening', listed: true, ...o });
  const urls: string[] = [];
  const serve = (f: (q: URLSearchParams) => unknown, status = 200) => { h.handler = async (req) => { const u = new URL(req.url); if (u.pathname === '/v1/leaderboard') urls.push(u.search); return json(f(u.searchParams), status); }; };
  const answer = (q: URLSearchParams, o: object = {}) => ({ category: q.get('category'), period: q.get('period'), computedAt: null, me: me(), entries: [entry()], ...o });
  beforeEach(() => { urls.length = 0; });

  it('asks for points today first, then the chosen period and category (independent of each other)', async () => {
    serve((q) => answer(q));
    mount('/board');
    await screen.findByText('4 ta shar');
    expect(urls).toEqual(['?category=points&period=today&limit=50']);
    fireEvent.click(screen.getByRole('radio', { name: 'Hafta' }));
    await waitFor(() => expect(urls.at(-1)).toBe('?category=points&period=week&limit=50'));
    fireEvent.click(screen.getByRole('radio', { name: 'Hammasi' }));
    await waitFor(() => expect(urls.at(-1)).toBe('?category=points&period=all&limit=50'));
    fireEvent.click(screen.getByRole('radio', { name: "Sovg'alar" }));
    await waitFor(() => expect(urls.at(-1)).toBe('?category=gifts&period=all&limit=50'));
    await screen.findByText("4 ta sovg'a"); // gifts are counted in gifts, not baubles
    expect(screen.getByRole('radio', { name: 'Hammasi' }).getAttribute('aria-checked')).toBe('true');
  });

  it('pins my own rank under the list, also when I am not in the listed top', async () => {
    serve((q) => answer(q));
    mount('/board');
    const panel = await screen.findByTestId('my-rank');
    expect(panel.textContent).toBe("12-o'rin · 3 ta shar");
    expect(screen.getByRole('region', { name: "Sizning o'rningiz" })).toBeTruthy();
    expect(screen.queryByText(/· Siz/)).toBeNull(); // my row is not in the list
  });

  it.each([
    ['no tree yet', { treeId: null, title: null, listed: false, rank: null, score: 0 }, 'Reytingga kirish uchun archa yarating'],
    ['hidden tree', { listed: false, rank: null, score: 0 }, "Archangiz reytingda ko'rinmaydi (archa sozlamalari)"],
    ['no score in the period', { rank: null, score: 0 }, "Bu davrda hali ball yo'q: o'rin berilmagan"],
  ])('says why there is no rank: %s', async (_n, m, text) => {
    serve((q) => answer(q, { me: me(m) }));
    mount('/board');
    expect((await screen.findByTestId('my-rank')).textContent).toBe(text);
  });

  it('shows when the board was last updated, or that it is live', async () => {
    serve((q) => answer(q, { computedAt: '2026-12-15T10:05:00Z' }));
    mount('/board');
    await waitFor(() => expect(screen.getByTestId('board-updated').textContent).toMatch(/^Yangilandi: /));
    cleanup();
    serve((q) => answer(q));
    mount('/board');
    await waitFor(() => expect(screen.getByTestId('board-updated').textContent).toBe('Jonli hisob'));
  });

  it('explains how points are counted, with the tie-break', async () => {
    serve((q) => answer(q));
    mount('/board');
    fireEvent.click(await screen.findByRole('button', { name: 'Ballar qanday hisoblanadi' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toMatch(/\(1, 2, 2, 4\)/);
    expect(dialog.textContent).toMatch(/qaytarilgan sovg'a hisobga olinmaydi/i);
  });

  it('opens a friend\'s tree from its row; my own row is not a link; a server error offers a retry', async () => {
    serve((q) => answer(q, { entries: [entry(), entry({ rank: 2, treeId: '33333333-3333-4333-8333-333333333333', ownerName: 'Me', isMe: true })] }));
    const r = mount('/board');
    expect((await screen.findByRole('button', { name: /Siz/ })).hasAttribute('disabled')).toBe(true);
    fireEvent.click(await screen.findByRole('button', { name: /Dilnoza/ }));
    await waitFor(() => expect(r.state.location.pathname).toBe(`/g/${ID}`));
    cleanup();
    serve(() => ({ error: 'REGION_REQUIRED' }), 409);
    mount('/board');
    await screen.findByRole('button', { name: 'Qayta urinish' });
  });
});
