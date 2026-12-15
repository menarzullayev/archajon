import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { AuthProvider } from '../auth/AuthProvider.tsx';
import { I18nProvider } from '../i18n/index.tsx';
import { routes } from '../App.tsx';
import { setToken } from '../api/session.ts';
import { act, AUTH_OK, launch, stubApi } from '../test/harness.tsx';
import { Login } from '../screens/Login.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const ALL = ['users.search', 'finance.refunds_list', 'content.reports_list', 'moderation.appeals_list', 'support.tickets_list', 'system.status', 'admin.audit', 'admin.roles_list', 'extras.owner_stats'];
function app(role: string, actions: string[], path = '/') {
  setToken(null);
  stubApi((c) => {
    if (c.path === '/v1/auth') return { json: AUTH_OK };
    if (c.path === '/v1/admin/actions' && c.method === 'GET') return { json: { role, actions: actions.map((a) => act(a)) } };
    return { json: { status: 'done', action: 'x', result: { requests: [], reports: [], tickets: [], entries: [], admins: [], services: {}, failedSchedules: [], schedules: [], backups: [], live: { users: 1, newToday: 0, banned: 0, trees: 0 }, rollups: [], funnel: [] } } };
  });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return render(<QueryClientProvider client={new QueryClient()}><I18nProvider telegramLang="uz"><AuthProvider launch={launch}><RouterProvider router={router} /></AuthProvider></I18nProvider></QueryClientProvider>);
}
const navNames = () => within(screen.getByRole('navigation')).getAllByRole('link').map((a) => a.textContent);

describe('role-aware navigation', () => {
  it('owner sees every section', async () => {
    app('owner', ALL);
    await screen.findByRole('navigation');
    expect(navNames()).toEqual(['Bosh', 'Foydalanuvchilar', 'Moliya', 'Kontent', 'Moderatsiya', 'Support', 'Tizim', 'Jurnallar', 'Rollar']);
  });
  it('support sees users, content, support and system only', async () => {
    app('support', ['users.search', 'content.reports_list', 'support.tickets_list', 'system.status']);
    await screen.findByRole('navigation');
    expect(navNames()).toEqual(['Bosh', 'Foydalanuvchilar', 'Kontent', 'Support', 'Tizim']);
  });
  it('finance sees finance and system, not users or support', async () => {
    app('finance', ['finance.refunds_list', 'finance.report_revenue', 'system.status', 'content.legal_list']);
    await screen.findByRole('navigation');
    expect(navNames()).toEqual(['Bosh', 'Moliya', 'Kontent', 'Tizim']);
  });
  it('a typed URL to a hidden section shows "no access" instead of the page', async () => {
    app('support', ['users.search', 'system.status'], '/finance');
    expect(await screen.findByText('Bu bo\'lim sizning rolingizga ochiq emas.')).toBeInTheDocument();
  });
  it('a stranger (403 from the catalogue) gets the no-access screen, not the app', async () => {
    setToken(null);
    stubApi((c) => (c.path === '/v1/auth' ? { json: AUTH_OK } : { status: 403, json: { error: 'FORBIDDEN' } }));
    render(<QueryClientProvider client={new QueryClient()}><I18nProvider telegramLang="uz"><AuthProvider launch={launch}><RouterProvider router={createMemoryRouter(routes)} /></AuthProvider></I18nProvider></QueryClientProvider>);
    expect(await screen.findByText('Ruxsat yo\'q')).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).toBeNull();
  });
  it('switching the language relabels the navigation (ru)', async () => {
    app('owner', ['users.search', 'system.status']);
    const sel = await screen.findByLabelText('Til');
    fireEvent.change(sel, { target: { value: 'ru' } });
    await waitFor(() => expect(navNames()).toEqual(['Главная', 'Пользователи', 'Система']));
  });
});

describe('web login page', () => {
  const wrap = (ui: React.ReactElement) => render(<I18nProvider telegramLang="uz">{ui}</I18nProvider>);
  it('is disabled with a clear message while VITE_TG_OIDC_CLIENT_ID is unset', () => {
    wrap(<Login error={null} clientId="" />);
    expect(screen.getByRole('button', { name: 'Telegram bilan kirish' })).toBeDisabled();
    expect(screen.getByRole('note')).toHaveTextContent('VITE_TG_OIDC_CLIENT_ID');
  });
  it('is enabled with a client id and shows a mapped error after a failed return', () => {
    wrap(<Login error="UNAUTHORIZED" clientId="123" />);
    expect(screen.getByRole('button', { name: 'Telegram bilan kirish' })).toBeEnabled();
    expect(screen.getByRole('alert')).toHaveTextContent('Kirib bo\'lmadi');
  });
});
