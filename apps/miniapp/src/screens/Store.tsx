import { useMutation, useQueryClient } from '@tanstack/react-query';
import { POINT_PACKS, PRO_SUBSCRIPTION, REFUND_WINDOW_DAYS } from '@archajon/shared/prices';
import { useState } from 'react';
import { useNavigate } from 'react-router';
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
import { Sheet } from '../ui/Sheet.tsx';
import { BootError, ErrorState, Skeleton } from '../ui/States.tsx';

const MSG: Record<PayResult, Key> = { paid: 'uiPaid', cancelled: 'uiPayCancelled', failed: 'uiPayFailed', pending: 'uiPayPending' };
/** The pack the design marks as the most bought one (Stitch 43 "Mashhur"). */
const POPULAR_POINTS = 10;
type Tab = 'points' | 'pro';

/** Points balance and Stars packs. The API asks the ledger for the invoice link; the ledger sets the price and credits the points. */
export function Store() {
  const { t } = useI18n();
  const { boot, retry } = useBoot();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const balance = useBalance(boot.status === 'ready');
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('points');
  const [pack, setPack] = useState<(typeof POINT_PACKS)[number] | null>(null);
  const buy = useMutation({
    mutationFn: async (itemId: string) => payInvoice((await unwrap(api.POST('/v1/invoices', { body: { itemId } }))).link),
    onError: () => toast(t('uiPayFailed'), 'error'),
    onSuccess: async (r) => { setPack(null); toast(t(MSG[r]), r === 'paid' ? 'success' : 'error'); haptic.notify(r === 'paid' ? 'success' : 'warning'); if (r === 'paid' || r === 'pending') await qc.invalidateQueries({ queryKey: ['me', 'balance'] }); },
  });
  if (boot.status === 'pending' || (boot.status === 'ready' && balance.isPending)) return <Skeleton />;
  if (boot.status !== 'ready') return <BootError boot={boot} retry={retry} />;
  if (balance.error) return <ErrorState error={balance.error} onRetry={() => void balance.refetch()} />;
  const current = balance.data!.balance;
  const tabClass = (on: boolean) => `press min-h-12 flex-1 rounded-full px-5 text-sm font-semibold ${on ? 'bg-accent font-bold text-accent-ink' : 'bg-surface text-muted'}`;
  return (
    <>
      <Screen title={t('uiStoreTitle')}>
        <Card tone="raised" className="flex items-center gap-3"><span aria-hidden className="flex h-12 w-12 items-center justify-center rounded-full bg-accent text-accent-ink"><Icon name="star" /></span><p className="m-0 font-heading text-h3 font-bold">{t('uiBalance', { n: current })}</p></Card>
        <div role="tablist" aria-label={t('uiStoreTabs')} className="flex gap-2">
          <button type="button" role="tab" aria-selected={tab === 'points'} className={tabClass(tab === 'points')} onClick={() => setTab('points')}>{t('uiTabPoints')}</button>
          <button type="button" role="tab" aria-selected={tab === 'pro'} className={tabClass(tab === 'pro')} onClick={() => setTab('pro')}>Pro</button>
        </div>
        {tab === 'points' ? (
          <ul className="m-0 grid grid-cols-2 gap-3 p-0">
            {POINT_PACKS.map((p) => (
              <li key={p.id} className="relative flex list-none flex-col items-center gap-3 rounded-(--radius-base) bg-surface p-4 text-center">
                {p.points === POPULAR_POINTS && <span className="absolute -top-2 start-1/2 -translate-x-1/2 rtl:translate-x-1/2 rounded-full bg-accent px-2 py-0.5 text-xs font-bold text-accent-ink">{t('uiPopular')}</span>}
                <span aria-hidden className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-2 text-accent-text"><Icon name="sparkles" /></span>
                <span className="min-w-0 font-heading text-lg font-bold">{t('uiPackPoints', { n: p.points })}</span>
                <Button variant="accent" trailing="star" className="!px-3" disabled={buy.isPending} aria-label={`${t('uiBuy')}: ${t('uiPackPoints', { n: p.points })}, ${p.stars} ⭐`} onClick={() => setPack(p)}>{p.stars}</Button>
              </li>
            ))}
          </ul>
        ) : (
          <Card tone="raised" className="flex flex-col gap-3">
            <p className="m-0 flex items-center gap-2 font-heading text-h3 font-bold"><span aria-hidden className="text-accent-text"><Icon name="star" /></span>{t('uiProTitle')}</p>
            <p className="m-0 font-semibold text-accent-text">{t('uiProPrice', { stars: PRO_SUBSCRIPTION.stars })}</p>
            <p className="m-0 flex items-start gap-2"><span aria-hidden className="mt-0.5 text-success"><Icon name="checkCircle" /></span>{t('uiProBody')}</p>
            <Button variant="accent" trailing="star" onClick={() => navigate('/pro')}>{t('uiProSubscribe')}</Button>
          </Card>
        )}
      </Screen>
      <Nav />
      <Sheet open={pack !== null} onOpenChange={(o) => { if (!o) setPack(null); }} title={t('uiPurchaseTitle')} description={t('uiPurchaseNote')}>
        {pack && (<>
          <Card tone="outline" className="flex items-center justify-between gap-3"><span className="font-heading text-lg font-bold">{t('uiPackPoints', { n: pack.points })}</span><span className="text-accent-text">{pack.stars} ⭐</span></Card>
          <dl className="m-0 flex flex-col gap-2 p-0 text-sm">
            <div className="flex items-center justify-between gap-3"><dt className="text-muted">{t('uiBalanceNow')}</dt><dd className="m-0 font-semibold">{t('uiBalance', { n: current })}</dd></div>
            <div className="flex items-center justify-between gap-3"><dt className="text-muted">{t('uiBalanceAfter')}</dt><dd className="m-0 font-semibold">{t('uiBalance', { n: current + pack.points })}</dd></div>
          </dl>
          <p className="m-0 text-sm text-muted">{t('uiPurchaseRefundNote', { d: REFUND_WINDOW_DAYS })}</p>
          <Button variant="accent" busy={buy.isPending} onClick={() => { if (!buy.isPending) buy.mutate(pack.id); }}>{t('uiPay')}: {t('uiPurchaseLine', { points: pack.points, stars: pack.stars })}</Button>
        </>)}
      </Sheet>
    </>
  );
}
