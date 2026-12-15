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
  const [result, setResult] = useState<PayResult | null>(null);
  const buy = useMutation({
    mutationFn: async (itemId: string) => payInvoice((await unwrap(api.POST('/v1/invoices', { body: { itemId } }))).link),
    onSuccess: async (r) => { setResult(r); haptic.notify(r === 'paid' ? 'success' : 'warning'); if (r === 'paid' || r === 'pending') await qc.invalidateQueries({ queryKey: ['me', 'balance'] }); },
  });
  if (boot.status === 'pending' || (boot.status === 'ready' && balance.isPending)) return <Skeleton />;
  if (boot.status !== 'ready') return <BootError boot={boot} retry={retry} />;
  if (balance.error) return <ErrorState error={balance.error} onRetry={() => void balance.refetch()} />;
  return (
    <>
      <Screen title={t('uiStoreTitle')} hint={t('uiBalance', { n: balance.data!.balance })}>
        <ul className="m-0 flex flex-col gap-2 p-0">
          {POINT_PACKS.map((p) => (
            <li key={p.id} className="flex list-none items-center justify-between gap-3 rounded-(--radius-base) border border-line bg-surface p-3">
              <span className="font-heading text-lg">{t('uiPackPoints', { n: p.points })}</span>
              <Button className="!w-auto" disabled={buy.isPending} aria-label={`${t('uiBuy')}: ${t('uiPackPoints', { n: p.points })}, ${p.stars} ⭐`} onClick={() => { setResult(null); buy.mutate(p.id); }}>{p.stars} ⭐</Button>
            </li>
          ))}
        </ul>
        <p role="status" className="m-0 min-h-6 text-muted">{buy.error ? t('uiPayFailed') : result ? t(MSG[result]) : ''}</p>
      </Screen>
      <Nav />
    </>
  );
}
