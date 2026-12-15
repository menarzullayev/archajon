import type { ReactNode } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { useBoot } from '../boot.tsx';
import { useBackButton } from '../telegram/useBackButton.ts';
import { useI18n } from '../i18n/index.tsx';
import { IconButton } from './Button.tsx';
import { BootError, ErrorState, Skeleton } from './States.tsx';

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
export function Q<T>({ q, rows, children }: { q: UseQueryResult<T, unknown>; rows?: number; children: (data: T) => ReactNode }) {
  if (q.isPending) return <Skeleton {...(rows ? { rows } : {})} />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return <>{children(q.data as T)}</>;
}

/** Round back button at the top of a sub-screen; also wires the Telegram BackButton to the same target. */
export function Back({ to = '/profile' }: { to?: string }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const go = () => navigate(to, { replace: true });
  useBackButton(go);
  return <IconButton icon="back" label={t('uiBack')} onClick={go} className="self-start" />;
}
