import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { vi } from 'vitest';
import type { CatalogEntry, Risk } from '../api/admin.ts';
import { setToken } from '../api/session.ts';
import { AuthProvider } from '../auth/AuthProvider.tsx';
import { I18nProvider } from '../i18n/index.tsx';
import type { TelegramLaunch } from '../telegram/index.ts';
import { RunnerProvider } from '../ui/Runner.tsx';

export interface Seen { method: string; path: string; body: Record<string, any> | null }
type Reply = { status?: number; json: unknown };
/** Replaces fetch: `handler` answers every API call; every call is recorded in `seen`. */
export function stubApi(handler: (c: Seen) => Reply | undefined): Seen[] {
  const seen: Seen[] = [];
  vi.stubGlobal('fetch', vi.fn(async (req: Request) => {
    const body = req.method === 'GET' ? null : ((await req.json().catch(() => null)) as Seen['body']);
    const c = { method: req.method, path: new URL(req.url).pathname, body };
    seen.push(c);
    const r = handler(c) ?? { status: 404, json: { error: 'NOT_FOUND' } };
    return Response.json(r.json, { status: r.status ?? 200 });
  }));
  return seen;
}
export const act = (name: string, risk: Risk = 'low', reveals: string | null = null): CatalogEntry => ({ name, risk, reveals });
export const AUTH_OK = { token: 't', expiresIn: 3600, user: { id: 1, firstName: 'A', languageCode: 'uz', region: null, isNew: false } };
export const launch: TelegramLaunch = { initData: 'query_id=x&hash=y', startParam: null, languageCode: 'uz', scheme: null };

/** Signs in through a stubbed initData exchange with the given catalogue, then renders `ui` inside the runner. */
export function renderAdmin(ui: ReactElement, role: string, actions: CatalogEntry[], api: (c: Seen) => Reply | undefined = () => undefined): ReturnType<typeof render> & { seen: Seen[] } {
  setToken(null);
  const seen = stubApi((c) => {
    if (c.path === '/v1/auth') return { json: AUTH_OK };
    if (c.path === '/v1/admin/actions' && c.method === 'GET') return { json: { role, actions } };
    return api(c);
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const out = render(<QueryClientProvider client={qc}><I18nProvider telegramLang="uz"><AuthProvider launch={launch}><RunnerProvider>{ui}</RunnerProvider></AuthProvider></I18nProvider></QueryClientProvider>);
  return { ...out, seen };
}
