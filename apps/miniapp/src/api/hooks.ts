import { useQuery } from '@tanstack/react-query';
import { api } from './index.ts';
import { unwrap, type Api } from './client.ts';
import { ApiFailure } from './errors.ts';

export const myTreeQuery = (a: Api) => ({
  queryKey: ['trees', 'me'] as const,
  queryFn: () => unwrap(a.GET('/v1/trees/me')),
  // a missing tree is an answer (the user has none yet), not a failure to retry
  retry: (n: number, e: unknown) => !(e instanceof ApiFailure && (e.code === 'NOT_FOUND' || e.status === 401 || e.status === 503)) && n < 2,
});
export const meQuery = (a: Api) => ({ queryKey: ['me'] as const, queryFn: () => unwrap(a.GET('/v1/me')) });

export const useMyTree = (enabled: boolean) => useQuery({ ...myTreeQuery(api), enabled });
export const useMe = (enabled: boolean) => useQuery({ ...meQuery(api), enabled });

const noRetryOn4xx = (n: number, e: unknown) => !(e instanceof ApiFailure && e.status >= 400 && e.status < 500) && n < 2;
export const balanceQuery = (a: Api) => ({ queryKey: ['me', 'balance'] as const, queryFn: () => unwrap(a.GET('/v1/me/balance')), retry: noRetryOn4xx });
export const treeQuery = (a: Api, id: string) => ({ queryKey: ['trees', id] as const, queryFn: () => unwrap(a.GET('/v1/trees/{id}', { params: { path: { id } } })), retry: noRetryOn4xx });
export const quizQuery = (a: Api, id: string) => ({ queryKey: ['trees', id, 'quiz'] as const, queryFn: () => unwrap(a.GET('/v1/trees/{id}/quiz', { params: { path: { id } } })), retry: noRetryOn4xx });
export type Scope = 'day' | 'region' | 'friends';
export const boardQuery = (a: Api, scope: Scope) => ({ queryKey: ['leaderboard', scope] as const, queryFn: () => unwrap(a.GET('/v1/leaderboard', { params: { query: { scope, limit: 50 } } })), retry: noRetryOn4xx });

export const useBalance = (enabled: boolean) => useQuery({ ...balanceQuery(api), enabled });
export const useTree = (id: string, enabled: boolean) => useQuery({ ...treeQuery(api, id), enabled });
export const useQuiz = (id: string, enabled: boolean) => useQuery({ ...quizQuery(api, id), enabled });
export const useBoard = (scope: Scope, enabled: boolean) => useQuery({ ...boardQuery(api, scope), enabled });
