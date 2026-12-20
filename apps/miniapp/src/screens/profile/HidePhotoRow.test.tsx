// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../ui/Toast.tsx';

// Owner decision 54: the privacy switch in Settings. The API is the real client over a fake fetch, like the other screen tests.
const h = vi.hoisted(() => ({ handler: null as unknown as (req: Request) => Response | Promise<Response> }));
vi.mock('../../api/index.ts', async () => {
  const { createApi } = await import('../../api/client.ts');
  return { api: createApi({ baseUrl: 'http://api.test', getToken: () => 't', fetch: ((r: Request) => Promise.resolve(h.handler(r))) as unknown as typeof fetch }) };
});

const { I18nProvider } = await import('../../i18n/index.tsx');
const { HidePhotoRow } = await import('./parts.tsx');

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const puts: unknown[] = [];
const server = { hidePhoto: false, failPut: false, release: null as null | (() => void) };

function serve() {
  h.handler = async (req) => {
    const path = new URL(req.url).pathname;
    if (req.method === 'GET' && path === '/v1/me') return json({ id: 1, firstName: 'Ali', username: null, region: null, languageCode: 'uz', timezone: 'Asia/Tashkent', hasTree: false, invitedBy: null, hidePhoto: server.hidePhoto, look: {} });
    if (req.method === 'PUT' && path === '/v1/me') {
      const body = await req.clone().json() as { hidePhoto: boolean };
      puts.push(body);
      if (server.release === null) server.release = () => {};
      await new Promise<void>((res) => { server.release = res; });   // held until the test lets it go, so the optimistic state can be looked at
      if (server.failPut) return json({ error: 'INTERNAL' }, 500);
      server.hidePhoto = body.hidePhoto;
      return json({ region: null, languageCode: 'uz', timezone: 'Asia/Tashkent' });
    }
    return json({ error: 'NOT_FOUND' }, 404);
  };
}

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><I18nProvider><ToastProvider><HidePhotoRow /></ToastProvider></I18nProvider></QueryClientProvider>);
}
const sw = () => screen.getByRole('switch', { name: "Rasmim boshqalarning archasida ko'rinmasin" }) as HTMLButtonElement;

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('archajon.lang', 'uz');
  puts.length = 0;
  server.hidePhoto = false; server.failPut = false; server.release = null;
  serve();
});
afterEach(cleanup);

describe('HidePhotoRow (decision 54)', () => {
  it('shows the saved state, flips at once, sends hidePhoto and keeps it after the server confirms', async () => {
    mount();
    await waitFor(() => expect(sw().disabled).toBe(false));
    expect(sw().getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText(/bosh harfi ko'rinadi/)).toBeTruthy();   // the one-line hint

    fireEvent.click(sw());
    await waitFor(() => expect(sw().getAttribute('aria-checked')).toBe('true'));   // optimistic: the PUT is still held
    expect(puts).toEqual([{ hidePhoto: true }]);
    server.release!();
    await waitFor(() => expect(server.hidePhoto).toBe(true));
    await waitFor(() => expect(sw().getAttribute('aria-checked')).toBe('true'));
  });

  it('starts on when the account says so, and turning it off sends false', async () => {
    server.hidePhoto = true;
    mount();
    await waitFor(() => expect(sw().getAttribute('aria-checked')).toBe('true'));
    fireEvent.click(sw());
    await waitFor(() => expect(sw().getAttribute('aria-checked')).toBe('false'));
    expect(puts).toEqual([{ hidePhoto: false }]);
    server.release!();
    await waitFor(() => expect(server.hidePhoto).toBe(false));
  });

  it('goes back to the old state with a toast when the save fails', async () => {
    server.failPut = true;
    mount();
    await waitFor(() => expect(sw().disabled).toBe(false));
    fireEvent.click(sw());
    await waitFor(() => expect(sw().getAttribute('aria-checked')).toBe('true'));
    server.release!();
    await waitFor(() => expect(sw().getAttribute('aria-checked')).toBe('false'));
    expect(server.hidePhoto).toBe(false);
    expect(await screen.findByText('Nimadir xato ketdi')).toBeTruthy();
  });
});
