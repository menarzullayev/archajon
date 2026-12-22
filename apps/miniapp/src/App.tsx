import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense, useMemo, type ComponentType } from 'react';
import { createMemoryRouter, Navigate, RouterProvider } from 'react-router';
import { BootProvider } from './boot.tsx';
import { chunkLoader } from './lazyChunk.ts';
import { RouteError } from './ui/RouteError.tsx';
import { I18nProvider } from './i18n/index.tsx';
import { LookProvider } from './look/look.tsx';
import { Home } from './screens/Home.tsx';
import { Splash } from './screens/Splash.tsx';
import type { TelegramLaunch } from './telegram/index.ts';
import { Skeleton } from './ui/States.tsx';
import { Shell } from './ui/Shell.tsx';

// Screens outside the first-run and tree flow load on demand, so the main bundle stays under its budget (scripts/check-bundle.mjs).
const page = (load: () => Promise<{ default: ComponentType }>) => { const C = lazy(chunkLoader(load)); return () => <Suspense fallback={<Skeleton />}><C /></Suspense>; };
const Age = page(() => import('./screens/Age.tsx').then((m) => ({ default: m.Age })));
const Board = page(() => import('./screens/Board.tsx').then((m) => ({ default: m.Board })));
const Consent = page(() => import('./screens/Consent.tsx').then((m) => ({ default: m.Consent })));
const Store = page(() => import('./screens/Store.tsx').then((m) => ({ default: m.Store })));
const Under13 = page(() => import('./screens/Under13.tsx').then((m) => ({ default: m.Under13 })));
const Guess = page(() => import('./screens/Guess.tsx').then((m) => ({ default: m.Guess })));
const Account = (n: 'Profile' | 'Settings' | 'DataScreen' | 'Help' | 'About' | 'Blocked') => page(() => import('./screens/Account.tsx').then((m) => ({ default: m[n] })));
const Profile = Account('Profile'), Settings = Account('Settings'), DataScreen = Account('DataScreen'), Help = Account('Help'), About = Account('About'), Blocked = Account('Blocked');
const Money = (n: 'Wallet' | 'Promo' | 'SendPoints' | 'Refund' | 'Pro' | 'Transactions') => page(() => import('./screens/Money.tsx').then((m) => ({ default: m[n] })));
const Wallet = Money('Wallet'), Promo = Money('Promo'), SendPoints = Money('SendPoints'), Refund = Money('Refund'), Pro = Money('Pro'), Transactions = Money('Transactions');
const Ai = (n: 'AiHub' | 'AiNew' | 'AiJob' | 'AiHistory') => page(() => import('./screens/Ai.tsx').then((m) => ({ default: m[n] })));
const AiHub = Ai('AiHub'), AiNew = Ai('AiNew'), AiJob = Ai('AiJob'), AiHistory = Ai('AiHistory');
const Letters = page(() => import('./screens/Letters.tsx').then((m) => ({ default: m.Letters })));
const LinkLetterWrite = page(() => import('./screens/LinkLetter.tsx').then((m) => ({ default: m.LinkLetterWrite })));
const LinkLetterMine = page(() => import('./screens/LinkLetter.tsx').then((m) => ({ default: m.LinkLetterMine })));
const WriteLetter = page(() => import('./screens/Letters.tsx').then((m) => ({ default: m.WriteLetter })));
const CompatList = page(() => import('./screens/Compat.tsx').then((m) => ({ default: m.CompatList })));
const FindTree = page(() => import('./screens/FindTree.tsx').then((m) => ({ default: m.FindTree })));
const Spin = page(() => import('./screens/Spin.tsx').then((m) => ({ default: m.Spin })));
const Rounds = page(() => import('./screens/Rounds.tsx').then((m) => ({ default: m.Rounds })));
const FriendsTrees = page(() => import('./screens/FriendsTrees.tsx').then((m) => ({ default: m.FriendsTrees })));
const CompatTest = page(() => import('./screens/Compat.tsx').then((m) => ({ default: m.CompatTest })));
const GuestClaim = page(() => import('./screens/GuestClaim.tsx').then((m) => ({ default: m.GuestClaim })));
const GroupSecrets = page(() => import('./screens/Secrets.tsx').then((m) => ({ default: m.GroupSecrets })));
const LetterView = page(() => import('./screens/letters/LetterView.tsx').then((m) => ({ default: m.LetterView })));
const RegionPick = page(() => import('./screens/Region.tsx').then((m) => ({ default: m.RegionPick })));
const Tasks = page(() => import('./screens/Tasks.tsx').then((m) => ({ default: m.Tasks })));
const Portrait = page(() => import('./screens/Portrait.tsx').then((m) => ({ default: m.Portrait })));
const Achievements = page(() => import('./screens/Achievements.tsx').then((m) => ({ default: m.Achievements })));
// the making of the tree grew with the topic list, the bank and the editor (owner decisions 24-28): its own chunk, fetched shortly after start so "make my tree" opens at once
const loadCreate = () => import('./screens/Create.tsx');
const Create = page(() => loadCreate().then((m) => ({ default: m.Create })));
if (typeof window !== 'undefined') window.setTimeout(() => { void loadCreate().catch(() => {}); }, 2500);
const TreeSettings = page(() => import('./screens/TreeSettings.tsx').then((m) => ({ default: m.TreeSettings })));
const MyTrees = page(() => import('./screens/MyTrees.tsx').then((m) => ({ default: m.MyTrees })));
const Workshop = page(() => import('./screens/Workshop.tsx').then((m) => ({ default: m.Workshop })));
const Devices = page(() => import('./screens/Devices.tsx').then((m) => ({ default: m.Devices })));
const SantaList = page(() => import('./screens/Santa.tsx').then((m) => ({ default: m.SantaList })));
const SantaRoom = page(() => import('./screens/Santa.tsx').then((m) => ({ default: m.SantaRoom })));

export function App({ launch }: { launch: TelegramLaunch }) {
  const queryClient = useMemo(() => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false } } }), []);
  const router = useMemo(() => createMemoryRouter([{
    element: <Shell />,
    errorElement: <RouteError />,
    children: [
      { path: '/', element: <Splash /> },
      { path: '/consent', element: <Consent /> },
      { path: '/age', element: <Age /> },
      { path: '/under-13', element: <Under13 /> },
      { path: '/home', element: <Home /> },
      { path: '/create', element: <Create /> },
      { path: '/g/:id', element: <Guess /> },
      { path: '/board', element: <Board /> },
      { path: '/store', element: <Store /> },
      { path: '/tree/settings', element: <TreeSettings /> },
      { path: '/tree/rounds', element: <Rounds /> },
      { path: '/trees', element: <MyTrees /> },
      { path: '/portrait', element: <Portrait /> },
      { path: '/workshop', element: <Workshop /> },
      { path: '/devices', element: <Devices /> },
      { path: '/qorbobo', element: <SantaList /> },
      { path: '/qorbobo/:id', element: <SantaRoom /> },
      { path: '/letters', element: <Letters /> },
      { path: '/compat', element: <CompatList /> },
      { path: '/compat/:id', element: <CompatTest /> },
      { path: '/guest-claim/:token', element: <GuestClaim /> },
      { path: '/groups/:chatId/secrets', element: <GroupSecrets /> },
      { path: '/letters/link/new', element: <LinkLetterWrite /> },
      { path: '/letters/link', element: <LinkLetterMine /> },
      { path: '/letters/:id', element: <LetterView /> },
      { path: '/letter/new/:treeId', element: <WriteLetter /> },
      { path: '/profile', element: <Profile /> },
      { path: '/region', element: <RegionPick /> },
      { path: '/achievements', element: <Achievements /> },
      { path: '/friends', element: <FriendsTrees /> },
      { path: '/find', element: <FindTree /> },
      { path: '/spin', element: <Spin /> },
      { path: '/tasks', element: <Tasks /> },
      { path: '/wallet', element: <Wallet /> },
      { path: '/promo', element: <Promo /> },
      { path: '/send', element: <SendPoints /> },
      { path: '/refund', element: <Refund /> },
      { path: '/pro', element: <Pro /> },
      { path: '/transactions', element: <Transactions /> },
      { path: '/settings', element: <Settings /> },
      { path: '/data', element: <DataScreen /> },
      { path: '/help', element: <Help /> },
      { path: '/about', element: <About /> },
      { path: '/blocked', element: <Blocked /> },
      { path: '/ai', element: <AiHub /> },
      { path: '/ai/new/:kind', element: <AiNew /> },
      { path: '/ai/job/:id', element: <AiJob /> },
      { path: '/ai/history', element: <AiHistory /> },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  }]), []);
  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <BootProvider launch={launch}><LookProvider><RouterProvider router={router} /></LookProvider></BootProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}
