import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useMemo } from 'react';
import { createHashRouter, Navigate, Outlet, RouterProvider } from 'react-router';
import { ApiFailure } from './api/errors.ts';
import { AuthProvider, useAuth } from './auth/AuthProvider.tsx';
import { I18nProvider, useI18n } from './i18n/index.tsx';
import { Login } from './screens/Login.tsx';
import type { TelegramLaunch } from './telegram/index.ts';
import { Card, ErrorBox, Loading } from './ui/kit.tsx';
import { RunnerProvider } from './ui/Runner.tsx';
import { Shell, SECTIONS } from './ui/Shell.tsx';

function NoAccess({ title, body }: { title: string; body: string }) {
  return <div className="mx-auto flex min-h-full max-w-md flex-col justify-center p-4"><Card title={title}><p className="m-0">{body}</p></Card></div>;
}
/** A section the role has no action for shows "no access" instead of an empty page (B1 #15): the nav already hides it, this covers typed URLs. */
function Guard({ any, children }: { any: string[]; children: React.ReactNode }) {
  const { can } = useAuth();
  const { t } = useI18n();
  return any.some(can) ? <>{children}</> : <NoAccess title={t('noAccessTitle')} body={t('noPermission')} />;
}
const sec = (path: string) => SECTIONS.find((s) => s.path === path)!.any;
// every screen is its own chunk (budget: scripts/check-bundle.mjs); the shell and login stay in the entry chunk
const page = (path: string, load: () => Promise<Record<string, React.ComponentType<any>>>, name: string) => ({
  path,
  lazy: async () => { const C = (await load())[name]!; return { element: <Guard any={sec(path)}><C /></Guard> }; },
});

function Gate() {
  const { auth, retry } = useAuth();
  const { t } = useI18n();
  switch (auth.status) {
    case 'loading': return <div className="p-4"><span className="sr-only">{t('loginChecking')}</span><Loading /></div>;
    case 'login': return <Login error={auth.error} />;
    case 'no-access': return <NoAccess title={t('noAccessTitle')} body={t('noAccessBody')} />;
    case 'error': return <div className="p-4"><ErrorBox error={new ApiFailure(500, auth.code)} onRetry={retry} /></div>;
    case 'ready': return <RunnerProvider><Outlet /></RunnerProvider>;
  }
}
export const routes = [{
  element: <Gate />,
  children: [{
    element: <Shell />,
    children: [page('/', () => import('./screens/Dashboard.tsx'), 'Dashboard'), page('/users', () => import('./screens/Users.tsx'), 'Users'), page('/finance', () => import('./screens/Finance.tsx'), 'Finance'), page('/content', () => import('./screens/Content.tsx'), 'Content'), page('/moderation', () => import('./screens/Moderation.tsx'), 'Moderation'),
      page('/support', () => import('./screens/Support.tsx'), 'Support'), page('/system', () => import('./screens/System.tsx'), 'System'), page('/logs', () => import('./screens/Logs.tsx'), 'Logs'), page('/incidents', () => import('./screens/Incidents.tsx'), 'Incidents'), page('/incidents/:id', () => import('./screens/Incidents.tsx'), 'Incidents'), page('/roles', () => import('./screens/Roles.tsx'), 'Roles'), { path: '*', element: <Navigate to="/" replace /> }],
  }],
}];

export function App({ launch }: { launch: TelegramLaunch }) {
  const qc = useMemo(() => new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, refetchOnWindowFocus: false } } }), []);
  // hash routes: the OIDC return URL keeps its ?code on the plain path and the static host needs no rewrite rules
  const router = useMemo(() => createHashRouter(routes), []);
  return (
    <QueryClientProvider client={qc}>
      <I18nProvider telegramLang={launch.languageCode}>
        <AuthProvider launch={launch}><RouterProvider router={router} /></AuthProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}
