import { useQuery } from '@tanstack/react-query';
import { api } from './index.ts';
import { unwrap, type Api } from './client.ts';
import { ApiFailure } from './errors.ts';
import type { Region } from '../regions.ts';

export const myTreeQuery = (a: Api) => ({
  queryKey: ['trees', 'me'] as const,
  queryFn: () => unwrap(a.GET('/v1/trees/me')),
  // a missing tree is an answer (the user has none yet), not a failure to retry
  retry: (n: number, e: unknown) => !(e instanceof ApiFailure && (e.code === 'NOT_FOUND' || e.status === 401 || e.status === 403 || e.status === 503)) && n < 2,
});
const noRetryOn4xx = (n: number, e: unknown) => !(e instanceof ApiFailure && e.status >= 400 && e.status < 500) && n < 2;
export const meQuery = (a: Api) => ({ queryKey: ['me'] as const, queryFn: () => unwrap(a.GET('/v1/me')), retry: noRetryOn4xx });

/** The numbers of the first screen (open before the terms are accepted). */
export const statsQuery = (a: Api) => ({ queryKey: ['stats'] as const, queryFn: () => unwrap(a.GET('/v1/stats')), staleTime: 5 * 60_000, retry: false });
export const useStats = (enabled: boolean) => useQuery({ ...statsQuery(api), enabled });
/** The server's word on the gate: terms + privacy at the required version and an allowed age (the local copy is only a cache). */
export const gateQuery = (a: Api) => ({ queryKey: ['gate'] as const, queryFn: () => unwrap(a.GET('/v1/me/consents')), retry: noRetryOn4xx });
export const useGate = (enabled: boolean) => {
  const q = useQuery({ ...gateQuery(api), enabled });
  const d = q.data;
  return { ...q, open: d ? d.accepted && d.age.allowed && d.age.band !== null : undefined };
};

/** "Archalarim": all trees of the caller, one per topic; `current` is the one /v1/trees/me shows. */
export const myTreesQuery = (a: Api) => ({ queryKey: ['trees', 'mine'] as const, queryFn: () => unwrap(a.GET('/v1/me/trees')), retry: noRetryOn4xx });
export const useMyTree = (enabled: boolean) => useQuery({ ...myTreeQuery(api), enabled });
export const useMe = (enabled: boolean) => useQuery({ ...meQuery(api), enabled });
/** B4 item 3: the caller's variant of each active experiment (sticky on the server). */
export const experimentsQuery = (a: Api) => ({ queryKey: ['experiments'] as const, queryFn: () => unwrap(a.GET('/v1/me/experiments')), staleTime: 10 * 60_000, retry: noRetryOn4xx });
export const useExperiments = (enabled: boolean) => useQuery({ ...experimentsQuery(api), enabled });
/** The live feed of the first screen (open before the terms are accepted): new trees and friends milestones of the last 48 h. */
export const feedQuery = (a: Api) => ({ queryKey: ['feed'] as const, queryFn: () => unwrap(a.GET('/v1/feed/recent')), staleTime: 30_000, retry: noRetryOn4xx });
export const useFeed = (enabled: boolean) => useQuery({ ...feedQuery(api), enabled });

export const balanceQuery = (a: Api) => ({ queryKey: ['me', 'balance'] as const, queryFn: () => unwrap(a.GET('/v1/me/balance')), retry: noRetryOn4xx });
export const treeQuery = (a: Api, id: string) => ({ queryKey: ['trees', id] as const, queryFn: () => unwrap(a.GET('/v1/trees/{id}', { params: { path: { id } } })), retry: noRetryOn4xx });
export const quizQuery = (a: Api, id: string) => ({ queryKey: ['trees', id, 'quiz'] as const, queryFn: () => unwrap(a.GET('/v1/trees/{id}/quiz', { params: { path: { id } } })), retry: noRetryOn4xx });
export type Category = 'points' | 'gifts' | 'friends' | 'region';
export type Period = 'today' | 'week' | 'all';
/** `region`: another region's board (category region only, owner decision 38); default the caller's own. */
export const boardQuery = (a: Api, category: Category, period: Period, region?: Region) => ({ queryKey: ['leaderboard', category, period, region ?? null] as const, queryFn: () => unwrap(a.GET('/v1/leaderboard', { params: { query: { category, period, limit: 50, ...(region ? { region } : {}) } } })), retry: noRetryOn4xx });
/** The night globe's dots (owner decision 38): per region the ranked trees and points, cached for a minute. */
export const placesQuery = (a: Api) => ({ queryKey: ['leaderboard', 'places'] as const, queryFn: () => unwrap(a.GET('/v1/leaderboard/places')), staleTime: 60_000, retry: noRetryOn4xx });
export const usePlaces = (enabled: boolean) => useQuery({ ...placesQuery(api), enabled });

export const useBalance = (enabled: boolean) => useQuery({ ...balanceQuery(api), enabled });
export const useTree = (id: string, enabled: boolean) => useQuery({ ...treeQuery(api, id), enabled });
export const useQuiz = (id: string, enabled: boolean) => useQuery({ ...quizQuery(api, id), enabled });
export const useBoard = (category: Category, period: Period, enabled: boolean, region?: Region) => useQuery({ ...boardQuery(api, category, period, region), enabled });

// Screens added after the first release: each key matches one GET route of docs/api/openapi.json.
export const lettersQuery = (a: Api) => ({ queryKey: ['letters'] as const, queryFn: () => unwrap(a.GET('/v1/trees/me/letters')), retry: noRetryOn4xx });
export const sentLettersQuery = (a: Api) => ({ queryKey: ['letters', 'sent'] as const, queryFn: () => unwrap(a.GET('/v1/letters/sent')), retry: noRetryOn4xx });
export const entitlementsQuery = (a: Api) => ({ queryKey: ['me', 'entitlements'] as const, queryFn: () => unwrap(a.GET('/v1/me/entitlements')), retry: noRetryOn4xx });
/** Tree workshop (owner decisions 30, 31): the look catalogue with ownership and the caller's saved selection. */
export const looksQuery = (a: Api) => ({ queryKey: ['looks'] as const, queryFn: () => unwrap(a.GET('/v1/looks')), retry: noRetryOn4xx });
export const deletionQuery = (a: Api) => ({ queryKey: ['me', 'deletion'] as const, queryFn: async (): Promise<{ status: string; graceUntil?: string }> => unwrap(a.GET('/v1/me/deletion')), retry: noRetryOn4xx });
export const exportsQuery = (a: Api) => ({ queryKey: ['me', 'export'] as const, queryFn: () => unwrap(a.GET('/v1/me/export')), retry: noRetryOn4xx });
export const moderationQuery = (a: Api) => ({ queryKey: ['me', 'moderation'] as const, queryFn: () => unwrap(a.GET('/v1/me/moderation')), retry: noRetryOn4xx });
/** Polls a job every 3 s until it is done or failed. */
export const jobQuery = (a: Api, id: string) => ({
  queryKey: ['jobs', id] as const, queryFn: () => unwrap(a.GET('/v1/jobs/{id}', { params: { path: { id } } })), retry: noRetryOn4xx,
  refetchInterval: (q: { state: { data?: { state: string } | undefined } }) => (q.state.data && (q.state.data.state === 'done' || q.state.data.state === 'failed') ? false : 3000),
});

// ARCHA.51c: daily gift, tasks, streak, referral numbers
export const dailyQuery = (a: Api) => ({ queryKey: ['daily'] as const, queryFn: () => unwrap(a.GET('/v1/me/daily')), retry: noRetryOn4xx });
export const referralsQuery = (a: Api) => ({ queryKey: ['me', 'referrals'] as const, queryFn: () => unwrap(a.GET('/v1/me/referrals')), retry: noRetryOn4xx });
export const useDaily = (enabled: boolean) => useQuery({ ...dailyQuery(api), enabled });
// owner decision 20: the notifications centre, refreshed every minute while the home screen is open
export const inboxQuery = (a: Api) => ({ queryKey: ['inbox'] as const, queryFn: () => unwrap(a.GET('/v1/me/notifications')), refetchInterval: 60_000, retry: noRetryOn4xx });
export const useInbox = (enabled: boolean) => useQuery({ ...inboxQuery(api), enabled });
