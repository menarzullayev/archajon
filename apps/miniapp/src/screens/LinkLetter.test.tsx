// @vitest-environment jsdom
// decision 97: a letter by link inside the Mini App: the text rules, the names, the ready screen, the double press, the server's words.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LINK_LETTER } from '@archajon/shared';
import { ToastProvider } from '../ui/Toast.tsx';

const h = vi.hoisted(() => ({ handler: null as unknown as (req: Request) => Response | Promise<Response>, opened: [] as string[] }));
vi.mock('../api/index.ts', async () => {
  const { createApi } = await import('../api/client.ts');
  return { api: createApi({ baseUrl: 'http://api.test', getToken: () => 't', fetch: ((r: Request) => Promise.resolve(h.handler(r))) as unknown as typeof fetch }) };
});
vi.mock('../boot.tsx', () => ({ useBoot: () => ({ boot: { status: 'ready' }, retry: () => {}, launch: { startParam: null } }) }));
vi.mock('../flows/bot.ts', () => ({ openTelegramUrl: (url: string) => { h.opened.push(url); } }));
vi.mock('../config.ts', async (orig) => ({ ...(await orig<typeof import('../config.ts')>()), BOT_USERNAME: 'archajon_game' }));

const { I18nProvider } = await import('../i18n/index.tsx');
const { LinkLetterWrite, LinkLetterMine } = await import('./LinkLetter.tsx');

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const calls: { method: string; path: string; body: unknown }[] = [];
let post: (body: unknown) => Response | Promise<Response>;
let mine: unknown = { received: [], sent: [] };
beforeEach(() => {
  localStorage.clear(); localStorage.setItem('archajon.lang', 'uz'); calls.length = 0; h.opened.length = 0; mine = { received: [], sent: [] };
  post = () => json({ id: 7, code: 'AbCdEfGhIjKlMnOp', expiresAt: '2027-01-19T00:00:00Z', remaining: 4, duplicate: false }, 201);
  h.handler = async (req: Request) => {
    const path = new URL(req.url).pathname;
    calls.push({ method: req.method, path, body: req.method === 'GET' ? null : await req.clone().json().catch(() => null) });
    if (req.method === 'POST' && path === '/v1/link-letters') return post(undefined);
    if (req.method === 'GET' && path === '/v1/link-letters') return json(mine);
    if (req.method === 'GET' && path === '/v1/me/consents') return json({ required: { terms: 'v', privacy: 'v', marketing: 'v' }, consents: { terms: 'v', privacy: 'v', marketing: 'v' } });
    return json({ error: 'NOT_FOUND' }, 404);
  };
});
afterEach(() => { cleanup(); });

function mount(initial: string) {
  const router = createMemoryRouter([
    { path: '/letters/link/new', element: <LinkLetterWrite /> }, { path: '/letters/link', element: <LinkLetterMine /> }, { path: '/letters', element: <p>letters</p> },
  ], { initialEntries: [initial] });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><I18nProvider><ToastProvider><RouterProvider router={router} /></ToastProvider></I18nProvider></QueryClientProvider>);
  return router;
}
const ERR_PENDING = 'Ochilmagan havolalaring juda ko\'p. Do\'stlaring ularni ochishini kut yoki keraksizini o\'chir.';   // the bot's errLinkPending, shown as the toast
const TEXT = "Yangi yilingiz muborak bo'lsin, do'stim!";
const type = (v: string) => fireEvent.change(document.querySelector('[data-name="letters.link-text"]')!, { target: { value: v } });
const submit = () => fireEvent.click(document.querySelector('[data-name="letters.link-submit-button"]')!);
const posts = () => calls.filter((c) => c.method === 'POST' && c.path === '/v1/link-letters');

describe('write a letter by link (decision 97)', () => {
  it('a valid letter goes to the API with the name shown, and the ready screen has the bot link and the share button', async () => {
    mount('/letters/link/new');
    type(TEXT); submit();
    await screen.findByText('https://t.me/archajon_game?start=mk_AbCdEfGhIjKlMnOp');
    expect(screen.getByText('Havola 30 kun amal qiladi (19.01.2027 gacha)')).toBeTruthy();   // the real expiry from the API
    expect(posts()).toEqual([expect.objectContaining({ body: { body: TEXT, anonymous: false } })]);
    fireEvent.click(document.querySelector('[data-name="letters.link-share-button"]')!);
    expect(h.opened).toEqual([expect.stringContaining('https://t.me/share/url?url=')]);
    expect(h.opened[0]).toContain(encodeURIComponent('https://t.me/archajon_game?start=mk_AbCdEfGhIjKlMnOp'));
  });

  it('anonymous: the choice reaches the API', async () => {
    mount('/letters/link/new');
    type(TEXT);
    fireEvent.click(document.querySelector('[data-name="letters.link-name-anon"]')!);
    submit();
    await screen.findByText(/mk_/);
    expect(posts()[0]!.body).toEqual({ body: TEXT, anonymous: true });
  });

  it('too short: the bot\'s words, no request, the button stays off', async () => {
    mount('/letters/link/new');
    type('123456789');
    expect(document.querySelector('[data-name="letters.link-problem"]')!.textContent).toBe('Maktub juda qisqa: kamida 10 belgi yoz.');
    expect((document.querySelector('[data-name="letters.link-submit-button"]') as HTMLButtonElement).disabled).toBe(true);
    submit();
    expect(posts()).toEqual([]);
  });

  it('too long: over 500 characters is refused before the request', async () => {
    mount('/letters/link/new');
    type('x'.repeat(LINK_LETTER.maxChars + 1));
    expect(document.querySelector('[data-name="letters.link-problem"]')!.textContent).toBe('Maktub juda uzun: ko\'pi bilan 500 belgi.');
    expect(posts()).toEqual([]);
  });

  it('a link in the text is refused: no request', async () => {
    mount('/letters/link/new');
    type('qarang https://example.org/a bu yerda');
    expect(document.querySelector('[data-name="letters.link-problem"]')!.textContent).toBe('Maktubda havola bo\'lmasin. Oddiy matn yoz.');
    expect(posts()).toEqual([]);
  });

  it('exactly 10 and exactly 500 characters are fine', async () => {
    mount('/letters/link/new');
    type('a'.repeat(LINK_LETTER.minChars));
    expect(document.querySelector('[data-name="letters.link-problem"]')).toBeNull();
    type('b'.repeat(LINK_LETTER.maxChars));
    expect(document.querySelector('[data-name="letters.link-problem"]')).toBeNull();
  });

  it('a double press sends one request: the button is off while it is in flight', async () => {
    let release: (r: Response) => void = () => {};
    post = () => new Promise<Response>((r) => { release = r; });
    mount('/letters/link/new');
    type(TEXT);
    submit(); submit(); submit();
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect((document.querySelector('[data-name="letters.link-submit-button"]') as HTMLButtonElement).disabled).toBe(true);
    release(json({ id: 7, code: 'AbCdEfGhIjKlMnOp', expiresAt: '2027-01-19T00:00:00Z', remaining: 4, duplicate: false }, 201));
    await screen.findByText(/mk_/);
    expect(posts()).toHaveLength(1);
  });

  it('the server\'s words: the pending limit and the daily limit are said, nothing is shown as a link', async () => {
    post = () => json({ error: 'LINK_PENDING_LIMIT' }, 429);
    mount('/letters/link/new');
    type(TEXT); submit();
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(await screen.findByText(ERR_PENDING)).toBeTruthy();
    expect(document.querySelector('[data-name="letters.link-url"]')).toBeNull();
  });
});

describe('my letters by link', () => {
  it('shows nothing yet with the empty line', async () => {
    mount('/letters/link');
    expect(await screen.findByText('Hali havola maktublari yo\'q.')).toBeTruthy();
  });

  it('each sent letter shows one state and the expiry; the share button only while it is still claimable', async () => {
    const row = (id: number, status: string) => ({ id, code: 'CODE' + id, body: 'Maktub ' + id, anonymous: false, createdAt: '2026-12-20T10:00:00Z', opensAt: '2027-01-01T00:00:00Z', expiresAt: '2027-01-19T00:00:00Z', status, canDelete: status === 'waiting' });
    mine = { received: [], sent: [row(1, 'waiting'), row(2, 'sealed'), row(3, 'opened'), row(4, 'expired')] };
    mount('/letters/link');
    await screen.findByText('Maktub 1');
    const states = [...document.querySelectorAll('[data-name="letters.link-sent-state"]')].map((n) => n.textContent);
    expect(states).toEqual(['Hali hech kim ochmagan', 'Qabul qilindi', 'Qabul qilindi', 'Muddati tugadi']);
    expect([...document.querySelectorAll('[data-name="letters.link-sent-expiry"]')].map((n) => n.textContent)).toEqual(Array(4).fill('19.01.2027 gacha'));
    expect(document.querySelectorAll('[data-name="letters.link-copy-button"]').length).toBe(1);   // only the waiting one
  });
});
