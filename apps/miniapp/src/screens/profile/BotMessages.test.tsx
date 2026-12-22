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
const prefs = { friendAnswers: true, friendMode: 'each', letters: true, reminders: true };

function serve() {
  h.handler = async (req) => {
    const path = new URL(req.url).pathname;
    if (req.method === 'GET' && path === '/v1/me/notification-prefs') return json({ ...prefs });
    if (req.method === 'PUT' && path === '/v1/me/notification-prefs') {
      const body = await req.clone().json() as Partial<typeof prefs>;
      puts.push(body);
      Object.assign(prefs, body, 'friendMode' in body ? { friendAnswers: body.friendMode !== 'off' } : {});
      return json({ ...prefs });
    }
    return json({ error: 'NOT_FOUND' }, 404);
  };
}

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><I18nProvider><ToastProvider><BotMessagesRows /></ToastProvider></I18nProvider></QueryClientProvider>);
}

beforeEach(() => { localStorage.clear(); localStorage.setItem('archajon.lang', 'uz'); puts.length = 0; prefs.friendAnswers = true; prefs.friendMode = 'each'; prefs.letters = true; prefs.reminders = true; serve(); });
afterEach(cleanup);

describe('decision 98: Bot xabarlari switches', () => {
  it('idea 47: friend answers default to "Har safar"; the letters and reminders switches are on', async () => {
    mount();
    const each = await screen.findByRole('radio', { name: 'Har safar' });
    await waitFor(() => expect(each.getAttribute('aria-checked')).toBe('true'));
    expect(screen.getByRole('radio', { name: 'Jamlab' }).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByRole('switch', { name: 'Yangi maktublar' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('switch', { name: 'Eslatmalar' }).getAttribute('aria-checked')).toBe('true');
  });

  it('idea 47: "Jamlab" sends only friendMode=digest and shows the 3-hour hint; "O\'chiq" sends off; the letters switch stays on', async () => {
    mount();
    const digest = await screen.findByRole('radio', { name: 'Jamlab' });
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Har safar' }).getAttribute('aria-checked')).toBe('true'));
    fireEvent.click(digest);
    await waitFor(() => expect(puts).toEqual([{ friendMode: 'digest' }]));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Jamlab' }).getAttribute('aria-checked')).toBe('true'));
    expect(screen.getByText('3 soatda bir marta, bitta xabarda')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: "O'chiq" }));
    await waitFor(() => expect(puts).toEqual([{ friendMode: 'digest' }, { friendMode: 'off' }]));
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
    expect(screen.getByRole('radio', { name: 'Har safar' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('switch', { name: 'Yangi maktublar' }).getAttribute('aria-checked')).toBe('true');
  });
});
