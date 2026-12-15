import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useMemo } from 'react';
import { createMemoryRouter, Navigate, RouterProvider } from 'react-router';
import { BootProvider } from './boot.tsx';
import { I18nProvider } from './i18n/index.tsx';
import { Age } from './screens/Age.tsx';
import { Board } from './screens/Board.tsx';
import { Consent } from './screens/Consent.tsx';
import { Create } from './screens/Create.tsx';
import { Guess } from './screens/Guess.tsx';
import { Home } from './screens/Home.tsx';
import { Language } from './screens/Language.tsx';
import { Splash } from './screens/Splash.tsx';
import { Store } from './screens/Store.tsx';
import { Under13 } from './screens/Under13.tsx';
import type { TelegramLaunch } from './telegram/index.ts';
import { Shell } from './ui/Shell.tsx';

export function App({ launch }: { launch: TelegramLaunch }) {
  const queryClient = useMemo(() => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false } } }), []);
  const router = useMemo(() => createMemoryRouter([{
    element: <Shell telegramScheme={launch.scheme} />,
    children: [
      { path: '/', element: <Splash /> },
      { path: '/language', element: <Language /> },
      { path: '/consent', element: <Consent /> },
      { path: '/age', element: <Age /> },
      { path: '/under-13', element: <Under13 /> },
      { path: '/home', element: <Home /> },
      { path: '/create', element: <Create /> },
      { path: '/g/:id', element: <Guess /> },
      { path: '/board', element: <Board /> },
      { path: '/store', element: <Store /> },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  }]), [launch.scheme]);
  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider telegramLang={launch.languageCode}>
        <BootProvider launch={launch}><RouterProvider router={router} /></BootProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}
