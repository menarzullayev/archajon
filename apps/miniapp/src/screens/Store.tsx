import { useMutation, useQueryClient } from '@tanstack/react-query';
import { POINT_PACKS } from '@archajon/shared/prices';
import { useState } from 'react';
import { unwrap } from '../api/client.ts';
import { useBalance } from '../api/hooks.ts';
import { api } from '../api/index.ts';
import { useBoot } from '../boot.tsx';
import { payInvoice, type PayResult } from '../flows/share.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Key } from '../i18n/translate.ts';
import { haptic } from '../telegram/index.ts';
import { Button } from '../ui/Button.tsx';
import { Card } from '../ui/Card.tsx';
import { Icon } from '../ui/icons.tsx';
import { useToast } from '../ui/Toast.tsx';
import { Nav } from '../ui/Nav.tsx';
import { Screen } from '../ui/Screen.tsx';
import { BootError, ErrorState, Skeleton } from '../ui/States.tsx';

const MSG: Record<PayResult, Key> = { paid: 'uiPaid', cancelled: 'uiPayCancelled', failed: 'uiPayFailed', pending: 'uiPayPending' };

/** Points balance and Stars packs. The API asks the ledger for the invoice link; the ledger sets the price and credits the points. */
export function Store() {
  const { t } = useI18n();
  const { boot, retry } = useBoot();
  const qc = useQueryClient();
  const balance = useBalance(boot.status === 'ready');
  const toast = useToast();
  const buy = useMutation({
    mutationFn: async (itemId: string) => payInvoice((await unwrap(api.POST('/v1/invoices', { body: { itemId } }))).link),
    onError: () => toast(t('uiPayFailed'), 'error'),
    onSuccess: async (r) => { toast(t(MSG[r]), r === 'paid' ? 'success' : 'error'); haptic.notify(r === 'paid' ? 'success' : 'warning'); if (r === 'paid' || r === 'pending') await qc.invalidateQueries({ queryKey: ['me', 'balance'] }); },
  });
  if (boot.status === 'pending' || (boot.status === 'ready' && balance.isPending)) return <Skeleton />;
  if (boot.status !== 'ready') return <BootError boot={boot} retry={retry} />;
  if (balance.error) return <ErrorState error={balance.error} onRetry={() => void balance.refetch()} />;
  return (
    <>
      <Screen title={t('uiStoreTitle')}>
        <Card tone="raised" className="flex items-center gap-3"><span aria-hidden className="flex h-12 w-12 items-center justify-center rounded-full bg-accent text-accent-ink"><Icon name="star" /></span><p className="m-0 font-heading text-h3 font-bold">{t('uiBalance', { n: balance.data!.balance })}</p></Card>
        <ul className="m-0 grid grid-cols-2 gap-3 p-0">
          {POINT_PACKS.map((p) => (
            <li key={p.id} className="flex list-none flex-col items-center gap-3 rounded-(--radius-base) bg-surface p-4 text-center">
              <span aria-hidden className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-2 text-accent-text"><Icon name="sparkles" /></span>
              <span className="min-w-0 font-heading text-lg font-bold">{t('uiPackPoints', { n: p.points })}</span>
              <Button variant="accent" trailing="star" className="!px-3" disabled={buy.isPending} aria-label={`${t('uiBuy')}: ${t('uiPackPoints', { n: p.points })}, ${p.stars} ⭐`} onClick={() => buy.mutate(p.id)}>{p.stars}</Button>
            </li>
          ))}
        </ul>
      </Screen>
      <Nav />
    </>
  );
}
