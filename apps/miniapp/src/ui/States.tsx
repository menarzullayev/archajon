import { openLink } from '@telegram-apps/sdk';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ApiFailure, errorView } from '../api/errors.ts';
import type { Boot } from '../boot.tsx';
import { BOT_USERNAME } from '../config.ts';
import { useI18n } from '../i18n/index.tsx';
import { ScenePine } from './art.tsx';
import { Button } from './Button.tsx';
import { Icon } from './icons.tsx';
import { GateSheet } from './GateSheetLazy.tsx';
import { Screen } from './Screen.tsx';

/** Loading placeholder: card-shaped shimmer rows; the sweep stops under prefers-reduced-motion (global CSS rule). */
export function Skeleton({ rows = 3 }: { rows?: number }) {
  const { t } = useI18n();
  return (
    <div role="status" aria-busy="true" data-name="shell.loading-skeleton" aria-label={t('uiLoading')} className="flex flex-col gap-3 pt-6">
      {Array.from({ length: rows }, (_, i) => <div key={i} className="shimmer h-14 rounded-(--radius-base)" style={{ width: i === 0 ? '60%' : '100%' }} />)}
    </div>
  );
}

/** Offline, maintenance or server error, chosen from the failure; the retry button is optional. */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  // the API refuses most routes until the terms and an age are in (onboarding v2 asks only when the person acts): that is the gate, not an error
  if (error instanceof ApiFailure && (error.code === 'CONSENT_REQUIRED' || error.code === 'AGE_REQUIRED')) return <GateWall onRetry={onRetry} />;
  return <FailureView error={error} onRetry={onRetry} />;
}

/** Shown where a screen needs the terms and age first: one clean block (no second title, no filters behind it), one button that opens the gate sheet, then the screen loads again. */
export function GateWall({ onRetry }: { onRetry?: (() => void) | undefined }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  return (
    <>
      <div data-name="gatewall.screen" className="flex w-full flex-1 flex-col items-center gap-3 pt-4 text-center">
        <ScenePine name="gatewall.art" className="w-56" />
        <h2 data-name="gatewall.title" className="m-0 text-h1 leading-tight">{t('uiConsentTitle')}</h2>
        <p data-name="gatewall.hint" className="m-0 text-muted">{t('uiConsentNote')}</p>
        <Button name="gatewall.continue-button" variant="accent" className="mt-2" onClick={() => setOpen(true)}>{t('uiContinue')}</Button>
      </div>
      <GateSheet open={open} onOpenChange={setOpen} onDone={() => { void qc.invalidateQueries(); onRetry?.(); }} />
    </>
  );
}

/** Opens the bot's chat (the support line, and the link-letter flow that lives there). */
export function openBotChat(): void {
  if (!BOT_USERNAME) return;
  try { if (openLink.isAvailable()) { openLink(`https://t.me/${BOT_USERNAME}`); return; } } catch { /* fall through */ }
  window.open(`https://t.me/${BOT_USERNAME}`, '_blank', 'noopener');
}

/** A problem inside a screen that keeps its own title: one human line and a retry, no code (decision 84). */
export function InlineError({ text, onRetry }: { text: string; onRetry?: (() => void) | undefined }) {
  const { t } = useI18n();
  return (
    <div role="alert" data-name="shell.inline-error" className="glass-panel flex flex-col items-center gap-3 p-5 text-center">
      <p data-name="shell.inline-error-text" className="m-0">{text}</p>
      {onRetry && <Button name="shell.inline-error-retry" variant="accent" icon="refresh" onClick={onRetry}>{t('uiRetry')}</Button>}
    </div>
  );
}

function FailureView({ error, onRetry }: { error: unknown; onRetry?: (() => void) | undefined }) {
  const { t } = useI18n();
  const v = errorView(error);
  const server = v.title === 'uiErrorTitle'; // not offline, not maintenance: the answer was an error, so a way to write to support applies
  useEffect(() => { if (error instanceof ApiFailure) console.warn('[miniapp] request failed', error.status, error.code); }, [error]);
  const support = server && BOT_USERNAME ? openBotChat : null;
  return (
    <Screen name="error" align="center" art={<ScenePine name="error.art" mood="sleep" className="mt-4 w-56" />} title={t(v.title)} hint={t(v.body)}
      footer={(onRetry || support) && <>{onRetry && <Button name="error.retry-button" variant="accent" icon="refresh" onClick={onRetry}>{t('uiRetry')}</Button>}{support && <Button name="error.help-button" variant="ghost" onClick={support}>{t('uiErrorHelp')}</Button>}</>}>
      {v.title === 'uiMaintenanceTitle' && <p data-name="error.maintenance-note" className="m-0 text-sm text-muted">{t('uiMaintenanceSafe')}</p>}
    </Screen>
  );
}

export function EmptyState({ text, children, name }: { text: string; children?: React.ReactNode; name?: string | undefined }) {
  return (
    <div data-name={name} className="flex flex-col items-center gap-3 rounded-(--radius-base) bg-surface p-5 text-center text-muted">
      <ScenePine name={name && `${name}-art`} mood="sleep" className="w-40" />
      <p data-name={name && `${name}-text`} className="m-0">{text}</p>
      {children}
    </div>
  );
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
  return useOnline() ? null : (
    <p role="alert" data-name="shell.offline-banner" className="m-0 mx-edge mt-2 flex items-center justify-center gap-2 rounded-(--radius-base) border border-danger bg-surface px-3 py-2 text-center text-sm text-ink">
      <Icon name="wifiOff" size={18} className="text-danger" />{t('uiOfflineTitle')}
    </p>
  );
}

/** The boot (initData exchange) failed or there is no Telegram around. */
export function BootError({ boot, retry }: { boot: Boot; retry: () => void }) {
  const { t } = useI18n();
  if (boot.status === 'no-telegram') return <Screen name="boot-error" align="center" art={<ScenePine name="boot-error.art" mood="sleep" className="mt-4 w-56" />} title={t('uiErrorTitle')} hint={t('uiAuthFailed')} footer={<Button name="boot-error.retry-button" variant="accent" icon="refresh" onClick={retry}>{t('uiRetry')}</Button>} />;
  return <ErrorState error={boot.status === 'error' ? new ApiFailure(0, boot.code) : null} onRetry={retry} />;
}
