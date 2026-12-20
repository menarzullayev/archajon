// @vitest-environment jsdom
// Decision 89: the Help page structure, the FAQ accordion, the two bot links and the legal/data buttons.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../ui/Toast.tsx';

const h = vi.hoisted(() => ({ open: vi.fn(), legal: vi.fn() }));
vi.mock('../config.ts', async (orig) => ({ ...(await orig<typeof import('../config.ts')>()), BOT_USERNAME: 'archajon_test_bot' }));
vi.mock('../flows/bot.ts', () => ({ openTelegramUrl: h.open }));
vi.mock('../flows/legal.ts', async (orig) => ({ ...(await orig<typeof import('../flows/legal.ts')>()), openLegal: h.legal }));
vi.mock('../boot.tsx', () => ({ useBoot: () => ({ boot: { status: 'ready' }, retry: () => {}, launch: { startParam: null } }) }));

const { I18nProvider } = await import('../i18n/index.tsx');
const { Help } = await import('./Account.tsx');

function mount() {
  const router = createMemoryRouter([
    { path: '/help', element: <Help /> },
    { path: '/data', element: <p>data-screen</p> },
    { path: '/profile', element: <p>profile</p> },
  ], { initialEntries: ['/help'] });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><I18nProvider><ToastProvider><RouterProvider router={router} /></ToastProvider></I18nProvider></QueryClientProvider>);
  return router;
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('archajon.lang', 'uz');
  h.open.mockReset();
  h.legal.mockReset();
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Yordam (Help) page', () => {
  it('shows the intro, the two bot buttons and six questions, all answers closed', async () => {
    mount();
    expect(await screen.findByText("Savoling bormi? Javobini shu yerdan top yoki botda yordam so'ra.")).toBeTruthy();
    expect(screen.getByRole('button', { name: '💬 Botda yordam olish' })).toBeTruthy();
    expect(screen.getByRole('button', { name: "⭐ To'lov bo'yicha yordam" })).toBeTruthy();
    for (let n = 1; n <= 6; n++) {
      const q = document.querySelector(`[data-name="help.faq-${n}-question"]`) as HTMLButtonElement | null;
      expect(q, `question ${n}`).not.toBeNull();
      expect(q!.getAttribute('aria-expanded')).toBe('false');
      expect((document.querySelector(`[data-name="help.faq-${n}-answer"]`) as HTMLElement).hidden).toBe(true);
    }
  });

  it('a question opens and closes its answer (accordion)', async () => {
    mount();
    const question = await waitFor(() => {
      const el = document.querySelector('[data-name="help.faq-1-question"]') as HTMLButtonElement | null;
      if (!el) throw new Error('not yet');
      return el;
    });
    const answer = document.querySelector('[data-name="help.faq-1-answer"]') as HTMLElement;
    fireEvent.click(question);
    expect(question.getAttribute('aria-expanded')).toBe('true');
    expect(answer.hidden).toBe(false);
    expect(answer.textContent).toContain('10 ta savolga javob berasan');
    fireEvent.click(question);
    expect(question.getAttribute('aria-expanded')).toBe('false');
    expect(answer.hidden).toBe(true);
  });

  it('the two buttons open the bot on the support payloads', async () => {
    mount();
    fireEvent.click(await screen.findByRole('button', { name: '💬 Botda yordam olish' }));
    expect(h.open).toHaveBeenLastCalledWith('https://t.me/archajon_test_bot?start=feedback');
    fireEvent.click(screen.getByRole('button', { name: "⭐ To'lov bo'yicha yordam" }));
    expect(h.open).toHaveBeenLastCalledWith('https://t.me/archajon_test_bot?start=paysupport');
  });

  it('the privacy answer opens the policy in the person\'s language; the data answer goes to the data screen', async () => {
    const router = mount();
    fireEvent.click(await waitFor(() => document.querySelector('[data-name="help.faq-5-question"]') as HTMLButtonElement));
    fireEvent.click(screen.getByRole('button', { name: 'Maxfiylik siyosati' }));
    expect(h.legal).toHaveBeenCalledWith('privacy', 'uz');
    fireEvent.click(document.querySelector('[data-name="help.faq-6-question"]') as HTMLButtonElement);
    fireEvent.click(screen.getByRole('button', { name: "Ma'lumotlarimga o'tish" }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/data'));
  });

  it('the report note names the existing "Shikoyat qilish" action', async () => {
    mount();
    const body = await waitFor(() => document.querySelector('[data-name="help.report-body"]') as HTMLElement);
    expect(body.textContent).toContain('«Shikoyat qilish»');
    expect(within(document.querySelector('[data-name="help.report"]') as HTMLElement).getByText('Nomaqbul kontentni ko\'rdingmi?')).toBeTruthy();
  });
});
