import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from './index.ts';
import { unwrap, type Api } from './client.ts';
import { ApiFailure } from './errors.ts';

export type Risk = 'low' | 'medium' | 'high';
export type Role = 'owner' | 'moderator' | 'support' | 'viewer' | 'finance';
export interface CatalogEntry { name: string; risk: Risk; reveals: string | null }
export interface Catalog { role: Role; actions: CatalogEntry[] }
export interface ActionBody { name?: string; input?: Record<string, unknown>; reason?: string; confirm?: string; prepare?: boolean; cancel?: string }
export type ActionResponse =
  | { status: 'done'; action: string; result: unknown }
  | { status: 'pending'; token: string; expiresAt: string; action: string; risk: Risk; preview: unknown }
  | { status: 'cancelled' };

export const fetchCatalog = (a: Api = api) => unwrap(a.GET('/v1/admin/actions')) as Promise<Catalog>;
export const callAction = (body: ActionBody, a: Api = api) => unwrap(a.POST('/v1/admin/actions', { body })) as Promise<ActionResponse>;

/** Runs a low-risk (read) action and returns its result. */
export async function readAction<T>(name: string, input: Record<string, unknown> = {}): Promise<T> {
  const r = await callAction({ name, input });
  if (r.status !== 'done') throw new ApiFailure(500, 'INTERNAL');
  return r.result as T;
}

const noRetry4xx = (n: number, e: unknown) => !(e instanceof ApiFailure && e.status >= 400 && e.status < 500) && n < 2;
export function useRead<T>(name: string, input: Record<string, unknown> = {}, enabled = true, keep = false) {
  return useQuery({ queryKey: ['admin', name, input], queryFn: () => readAction<T>(name, input), enabled, retry: noRetry4xx, ...(keep ? { placeholderData: keepPreviousData } : {}) });
}
