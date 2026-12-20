import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { signIn } from './api/auth.ts';
import { ApiFailure } from './api/errors.ts';
import { api } from './api/index.ts';
import { setRenewer } from './api/session.ts';
import { syncTimezone } from './api/timezone.ts';
import { useI18n } from './i18n/index.tsx';
import type { TelegramLaunch } from './telegram/index.ts';

export type Boot = { status: 'pending' | 'ready' | 'no-telegram'; restricted?: boolean } | { status: 'error'; code: string };
interface Ctx { boot: Boot; retry: () => void; launch: TelegramLaunch }
const BootCtx = createContext<Ctx | null>(null);

/** Exchanges the Telegram initData for a session once at start; outside Telegram there is nothing to exchange. */
export function BootProvider({ launch, children }: { launch: TelegramLaunch; children: ReactNode }) {
  const [boot, setBoot] = useState<Boot>({ status: 'pending' });
  const [attempt, setAttempt] = useState(0);
  const { adopt } = useI18n();
  const qc = useQueryClient();
  // the same exchange renews an expiring or refused session, then every open screen loads again (owner decision 96)
  useEffect(() => {
    if (!launch.initData) return;
    const initData = launch.initData;
    setRenewer(async () => {
      try { await signIn(api, initData, launch.startParam ?? undefined); void qc.invalidateQueries(); return true; } catch { return false; }
    });
    return () => setRenewer(null);
  }, [launch, qc]);
  useEffect(() => {
    let live = true;
    if (!launch.initData) { setBoot({ status: 'no-telegram' }); return; }
    setBoot({ status: 'pending' });
    signIn(api, launch.initData, launch.startParam ?? undefined).then(
      (u) => { if (!live) return; adopt(u.languageChosen ? u.languageCode : null); if (!('restricted' in u)) void syncTimezone(api, u.timezone); setBoot({ status: 'ready', ...('restricted' in u ? { restricted: true } : {}) }); },
      (e: unknown) => live && setBoot({ status: 'error', code: e instanceof ApiFailure ? e.code : 'INTERNAL' }),
    );
    return () => { live = false; };
  }, [launch, attempt, adopt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return <BootCtx.Provider value={{ boot, retry, launch }}>{children}</BootCtx.Provider>;
}
export function useBoot(): Ctx {
  const v = useContext(BootCtx);
  if (!v) throw new Error('useBoot outside BootProvider');
  return v;
}
