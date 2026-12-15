import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { fetchCatalog, type Catalog, type CatalogEntry } from '../api/admin.ts';
import { ApiFailure } from '../api/errors.ts';
import { api } from '../api/index.ts';
import { unwrap } from '../api/client.ts';
import { API_BASE } from '../config.ts';
import { setToken } from '../api/session.ts';
import type { TelegramLaunch } from '../telegram/index.ts';
import { exchangeCode, readCallback } from './oidc.ts';

export type Auth =
  | { status: 'loading' }
  | { status: 'login'; error: string | null }
  | { status: 'no-access' }
  | { status: 'error'; code: string }
  | { status: 'ready'; catalog: Catalog; via: 'telegram' | 'web' };
interface Ctx { auth: Auth; retry: () => void; signOut: () => void; can: (name: string) => boolean; entry: (name: string) => CatalogEntry | undefined; inTelegram: boolean }
const AuthCtx = createContext<Ctx | null>(null);

async function toCatalog(): Promise<Auth> {
  try { return { status: 'ready', catalog: await fetchCatalog(), via: 'web' }; } catch (e) {
    if (e instanceof ApiFailure && e.status === 403) return { status: 'no-access' };
    if (e instanceof ApiFailure && e.status === 401) return { status: 'login', error: null };
    return { status: 'error', code: e instanceof ApiFailure ? e.code : 'INTERNAL' };
  }
}

/** Inside Telegram: initData exchange (like the Mini App). In a browser: OIDC callback if we just came back, else the login page. The token stays in memory. */
export function AuthProvider({ launch, children }: { launch: TelegramLaunch; children: ReactNode }) {
  const [auth, setAuth] = useState<Auth>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const qc = useQueryClient();
  useEffect(() => {
    let live = true;
    const set = (a: Auth) => live && setAuth(a);
    (async () => {
      setAuth({ status: 'loading' });
      if (launch.initData) {
        try {
          const r = await unwrap(api.POST('/v1/auth', { body: { initData: launch.initData } }));
          setToken(r.token);
        } catch (e) { return set({ status: 'error', code: e instanceof ApiFailure ? e.code : 'INTERNAL' }); }
        const c = await toCatalog();
        return set(c.status === 'ready' ? { ...c, via: 'telegram' } : c);
      }
      const cb = readCallback(window.location.search);
      if (cb.kind !== 'none') window.history.replaceState(null, '', window.location.pathname + window.location.hash);   // the one-time code leaves the address bar
      if (cb.kind === 'error') return set({ status: 'login', error: cb.code });
      if (cb.kind === 'code') {
        try { setToken(await exchangeCode(API_BASE || window.location.origin, cb)); } catch (e) { return set({ status: 'login', error: e instanceof ApiFailure ? e.code : 'INTERNAL' }); }
        return set(await toCatalog());
      }
      set({ status: 'login', error: null });
    })();
    return () => { live = false; };
  }, [launch, attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const signOut = useCallback(() => { setToken(null); qc.clear(); setAuth({ status: 'login', error: null }); }, [qc]);
  const value = useMemo<Ctx>(() => {
    const names = auth.status === 'ready' ? new Map(auth.catalog.actions.map((a) => [a.name, a])) : new Map<string, CatalogEntry>();
    return { auth, retry, signOut, can: (n) => names.has(n), entry: (n) => names.get(n), inTelegram: launch.initData !== null };
  }, [auth, retry, signOut, launch]);
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}
export function useAuth(): Ctx {
  const v = useContext(AuthCtx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
