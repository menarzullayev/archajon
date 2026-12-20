import { useEffect, type ReactNode } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { useBoot } from '../boot.tsx';
import { useBackButton } from '../telegram/useBackButton.ts';
import { BootError, ErrorState, InlineError, Skeleton } from './States.tsx';
import { useBar } from './Shell.tsx';

/** Children render only after the Telegram sign-in finished, so their queries never run without a token. */
export function Authed({ children }: { children: ReactNode }) {
  const { boot, retry } = useBoot();
  const { pathname } = useLocation();
  if (boot.status === 'pending') return <Skeleton />;
  if (boot.status !== 'ready') return <BootError boot={boot} retry={retry} />;
  // a blocked person's session reaches only the decision and the appeal: every other screen sends them there
  if (boot.restricted && pathname !== '/blocked') return <Navigate to="/blocked" replace />;
  return <>{children}</>;
}

/** Loading, error (with retry) or the data. `render` gets the loaded value. */
export function Q<T>({ q, rows, children, failText }: { q: UseQueryResult<T, unknown>; rows?: number; children: (data: T) => ReactNode; failText?: string }) {
  if (q.isPending) return <Skeleton {...(rows ? { rows } : {})} />;
  if (q.error && failText) return <InlineError text={failText} onRetry={() => void q.refetch()} />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return <>{children(q.data as T)}</>;
}

/** Puts the back arrow in the app bar (Shell) of a sub-screen; also wires the Telegram BackButton to the same target. */
export function Back({ to = '/profile' }: { to?: string }) {
  const navigate = useNavigate();
  const { setBack } = useBar();
  useBackButton(() => navigate(to, { replace: true }));
  useEffect(() => { setBack(to); return () => setBack(null); }, [to, setBack]);
  return null;
}
