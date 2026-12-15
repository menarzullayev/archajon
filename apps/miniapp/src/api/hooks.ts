import { useQuery } from '@tanstack/react-query';
import { api } from './index.ts';
import { unwrap, type Api } from './client.ts';
import { ApiFailure } from './errors.ts';

export const myTreeQuery = (a: Api) => ({
  queryKey: ['trees', 'me'] as const,
  queryFn: () => unwrap(a.GET('/v1/trees/me')),
  // a missing tree is an answer (the user has none yet), not a failure to retry
  retry: (n: number, e: unknown) => !(e instanceof ApiFailure && (e.code === 'NOT_FOUND' || e.status === 401)) && n < 2,
});
export const meQuery = (a: Api) => ({ queryKey: ['me'] as const, queryFn: () => unwrap(a.GET('/v1/me')) });

export const useMyTree = (enabled: boolean) => useQuery({ ...myTreeQuery(api), enabled });
export const useMe = (enabled: boolean) => useQuery({ ...meQuery(api), enabled });
