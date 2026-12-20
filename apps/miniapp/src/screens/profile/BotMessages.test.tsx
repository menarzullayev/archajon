// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../ui/Toast.tsx';

// Decision 98: "Bot xabarlari" — the two push switches of Sozlamalar. Each is saved on the server (PUT) and the other one is untouched.
const h = vi.hoisted(() => ({ handler: null as unknown as (req: Request) => Response | Promise<Response> }));
vi.mock('../../api/index.ts', async () => {
  const { createApi } = await import('../../api/client.ts');
  return { api: createApi({ baseUrl: 'http://api.test', getToken: () => 't', fetch: ((r: Request) => Promise.resolve(h.handler(r))) as unknown as typeof fetch }) };
});

const { I18nProvider } = await import('../../i18n/index.tsx');
const { BotMessagesRows } = await import('./parts.tsx');

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const puts: unknown[] = [];
const prefs = { friendAnswers: true, letters: true, reminders: true };

function serve() {
  h.handler = async (req) => {
    const path = new URL(req.url).pathname;
    if (req.method === 'GET' && path === '/v1/me/notification-prefs') return json({ ...prefs });
    if (req.method === 'PUT' && path === '/v1/me/notification-prefs') {
      const body = await req.clone().json() as Partial<typeof prefs>;
      puts.push(body);
      Object.assign(prefs, body);
      return json({ ...prefs });
    }
    return json({ error: 'NOT_FOUND' }, 404);
  };
}

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><I18nProvider><ToastProvider><BotMessagesRows /></ToastProvider></I18nProvider></QueryClientProvider>);
}

beforeEach(() => { localStorage.clear(); localStorage.setItem('archajon.lang', 'uz'); puts.length = 0; prefs.friendAnswers = true; prefs.letters = true; prefs.reminders = true; serve(); });
afterEach(cleanup);

describe('decision 98: Bot xabarlari switches', () => {
  it('both are on when the person has not changed them, and each shows the server answer', async () => {
    mount();
    const friend = await screen.findByRole('switch', { name: "Do'stlar javobi" });
    await waitFor(() => expect(friend.getAttribute('aria-checked')).toBe('true'));
    expect(screen.getByRole('switch', { name: 'Yangi maktublar' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('switch', { name: 'Eslatmalar' }).getAttribute('aria-checked')).toBe('true');
  });

  it('switching friend answers off sends only that switch, and the letters switch stays on', async () => {
    mount();
    const friend = await screen.findByRole('switch', { name: "Do'stlar javobi" });
    await waitFor(() => expect(friend.getAttribute('aria-checked')).toBe('true'));
    fireEvent.click(friend);
    await waitFor(() => expect(puts).toEqual([{ friendAnswers: false }]));
    await waitFor(() => expect(screen.getByRole('switch', { name: "Do'stlar javobi" }).getAttribute('aria-checked')).toBe('false'));
    expect(screen.getByRole('switch', { name: 'Yangi maktublar' }).getAttribute('aria-checked')).toBe('true');
  });

  it('switching new letters off sends only the letters switch', async () => {
    mount();
    const letters = await screen.findByRole('switch', { name: 'Yangi maktublar' });
    await waitFor(() => expect(letters.getAttribute('aria-checked')).toBe('true'));
    fireEvent.click(letters);
    await waitFor(() => expect(puts).toEqual([{ letters: false }]));
  });

  it('decision 100: switching reminders off sends only that switch; the other two stay on', async () => {
    mount();
    const reminders = await screen.findByRole('switch', { name: 'Eslatmalar' });
    await waitFor(() => expect(reminders.getAttribute('aria-checked')).toBe('true'));
    fireEvent.click(reminders);
    await waitFor(() => expect(puts).toEqual([{ reminders: false }]));
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Eslatmalar' }).getAttribute('aria-checked')).toBe('false'));
    expect(screen.getByRole('switch', { name: "Do'stlar javobi" }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('switch', { name: 'Yangi maktublar' }).getAttribute('aria-checked')).toBe('true');
  });
});
