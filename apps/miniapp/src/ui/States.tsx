import { useEffect, useState } from 'react';
import { ApiFailure, errorView } from '../api/errors.ts';
import type { Boot } from '../boot.tsx';
import { useI18n } from '../i18n/index.tsx';
import { Button } from './Button.tsx';
import { Screen } from './Screen.tsx';

/** Loading placeholder; the pulse stops under prefers-reduced-motion (global CSS rule). */
export function Skeleton({ rows = 3 }: { rows?: number }) {
  const { t } = useI18n();
  return (
    <div role="status" aria-busy="true" aria-label={t('uiLoading')} className="flex flex-col gap-3 pt-6">
      {Array.from({ length: rows }, (_, i) => <div key={i} className="shimmer h-14 rounded-(--radius-base) bg-surface-2" />)}
    </div>
  );
}

/** Offline, maintenance or server error, chosen from the failure; the retry button is optional. */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useI18n();
  const v = errorView(error);
  return <Screen title={t(v.title)} hint={t(v.body)} footer={onRetry && <Button onClick={onRetry}>{t('uiRetry')}</Button>} />;
}

export function EmptyState({ text, children }: { text: string; children?: React.ReactNode }) {
  return <div className="flex flex-col items-center gap-3 rounded-(--radius-base) border border-line bg-surface p-5 text-center text-muted"><p className="m-0">{text}</p>{children}</div>;
}

export function useOnline(): boolean {
  const [on, setOn] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
  useEffect(() => {
    const up = () => setOn(true), down = () => setOn(false);
    window.addEventListener('online', up); window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, []);
  return on;
}

export function OfflineBanner() {
  const { t } = useI18n();
  return useOnline() ? null : <p role="alert" className="m-0 border-b-2 border-danger bg-surface-2 px-3 py-2 text-center text-sm text-ink">{t('uiOfflineTitle')}</p>;
}

/** The boot (initData exchange) failed or there is no Telegram around. */
export function BootError({ boot, retry }: { boot: Boot; retry: () => void }) {
  const { t } = useI18n();
  if (boot.status === 'no-telegram') return <Screen title={t('uiErrorTitle')} hint={t('uiAuthFailed')} footer={<Button onClick={retry}>{t('uiRetry')}</Button>} />;
  return <ErrorState error={boot.status === 'error' ? new ApiFailure(0, boot.code) : null} onRetry={retry} />;
}
