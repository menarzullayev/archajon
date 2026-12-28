import { TAB_ROUTES } from './ui/Nav.tsx';

/** Where the Telegram BackButton of an inner screen goes (decision 88): the screen it is opened from. The splash and the five tabs have none. */
const PARENTS: [RegExp, string][] = [
  [/^\/consent$/, '/'],
  [/^\/age$/, '/consent'],
  [/^\/under-13$/, '/'],
  [/^\/(create|tasks|tree\/settings|trees|workshop)$/, '/home'],
  [/^\/g\//, '/board'],
  [/^\/letters?\//, '/letters'],
  [/^\/ai\//, '/ai'],
  [/^\/(region|achievements|settings|data|help|about|blocked|ai|wallet)$/, '/profile'],
  [/^\/(promo|send|refund|pro|transactions)$/, '/wallet'],
];

/** The target of the BackButton for `pathname`; null on the splash and the root tabs (they show Close, never Back). */
export function backTarget(pathname: string): string | null {
  if (pathname === '/' || TAB_ROUTES.includes(pathname)) return null;
  return PARENTS.find(([re]) => re.test(pathname))?.[1] ?? '/home';
}

/** One concrete path for every registered route (the tests walk them): tabs, the splash, and every inner screen. */
export const ROUTE_SAMPLES = [
  '/', '/consent', '/age', '/under-13', '/home', '/create', '/g/1', '/board', '/store', '/tree/settings', '/trees', '/workshop',
  '/spin', '/tree/rounds', '/letters', '/letters/1', '/letter/new/1', '/profile', '/region', '/achievements', '/tasks', '/wallet', '/promo', '/send',
  '/refund', '/pro', '/transactions', '/settings', '/data', '/help', '/about', '/blocked', '/ai', '/ai/new/poem', '/ai/job/1', '/ai/history',
];
