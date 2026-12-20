import '../styles/lazy.css';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle, Crown, Sparkle } from '@phosphor-icons/react';
import { packSavings, POINT_PACKS, PRO_SUBSCRIPTION, REFUND_WINDOW_DAYS } from '@archajon/shared/prices';
import { useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router';
import { unwrap } from '../api/client.ts';
import { useBalance } from '../api/hooks.ts';
import { api } from '../api/index.ts';
import { useBoot } from '../boot.tsx';
import { payInvoice, type PayResult } from '../flows/share.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Key } from '../i18n/translate.ts';
import { haptic } from '../telegram/index.ts';
import { BalanceHero } from '../ui/BalanceHero.tsx';
import { Button } from '../ui/Button.tsx';
import { useToast } from '../ui/Toast.tsx';
import { Screen } from '../ui/Screen.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { BootError, ErrorState, Skeleton } from '../ui/States.tsx';

const MSG: Record<PayResult, Key> = { paid: 'uiPaid', cancelled: 'uiPayCancelled', failed: 'uiPayFailed', pending: 'uiPayPending' };
/** decision 84 (the bot's rule, decision 73): each pack's saving per point against the 5-point pack; the biggest saving is the best value ("🔥 Eng tejamkor", gold frame, full width). */
const SAVINGS = packSavings();
const BEST_ID = SAVINGS.reduce((a, s) => (s.pct > a.pct ? s : a)).id;
/** Each pack comes in a little after the one above (capped, so a long list does not wait). */
const rowIn = (i: number): CSSProperties => ({ animationDelay: `${Math.min(i, 6) * 60}ms` });
type Tab = 'points' | 'pro';
const tabClass = (on: boolean) => `press min-h-12 rounded-full px-5 font-heading text-sm font-bold ${on ? 'bg-accent text-accent-ink' : 'text-muted'}`;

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
  return (
    <>
      <Screen name="store" title={t('uiStoreTitle')}>
        <BalanceHero name="store.balance" balance={current} />
        <div role="tablist" aria-label={t('uiStoreTabs')} data-name="store.tabs" className="glass-chip grid grid-cols-2 gap-1 rounded-full p-1">
          <button type="button" role="tab" data-name="store.tab-points" aria-selected={tab === 'points'} className={tabClass(tab === 'points')} onClick={() => setTab('points')}>{t('uiTabPoints')}</button>
          <button type="button" role="tab" data-name="store.tab-pro" aria-selected={tab === 'pro'} className={tabClass(tab === 'pro')} onClick={() => setTab('pro')}>Pro</button>
        </div>
        {tab === 'points' ? (
          <ul data-name="store.packs" className="m-0 grid grid-cols-2 gap-3 p-0">
            {POINT_PACKS.map((p, i) => {
              const best = p.id === BEST_ID;
              const pct = SAVINGS.find((x) => x.id === p.id)?.pct ?? 0;
              return (
                <li key={p.id} data-name="store.pack" className={`glass-panel page-in relative flex list-none flex-col items-center gap-3 p-4 text-center ${best ? 'col-span-2 pack-best' : ''}`} style={rowIn(i)}>
                  {best && <span data-name="store.pack-best-badge" className="absolute -top-2 start-1/2 -translate-x-1/2 rtl:translate-x-1/2 rounded-full bg-accent px-2 py-0.5 text-xs font-bold text-accent-ink">{t('ptsBestValue')}</span>}
                  <span aria-hidden data-name="store.pack-icon" className="gold-disc flex h-12 w-12 items-center justify-center rounded-full text-accent-text"><Sparkle size={26} weight="duotone" /></span>
                  <span data-name="store.pack-points" className="min-w-0 font-heading text-2xl leading-tight font-black">{t('uiPackPoints', { n: p.points })}</span>
                  {pct > 0 && <span data-name="store.pack-saving" className="text-sm font-semibold text-success">{`−${pct}%`}</span>}
                  <Button name="store.pack-buy-button" variant={best ? 'accent' : 'ghost'} className={best ? '!px-3' : 'glass-chip !px-3'} disabled={buy.isPending} aria-label={`${t('uiBuy')}: ${t('uiPackPoints', { n: p.points })}, ${p.stars} ⭐`} onClick={() => setPack(p)}>{`${p.stars} ⭐`}</Button>
                </li>
              );
            })}
          </ul>
        ) : (
          <section data-name="store.pro-card" className="glass-panel flex flex-col items-center gap-4 p-5 text-center">
            <span aria-hidden data-name="store.pro-icon" className="gold-disc flex h-16 w-16 items-center justify-center rounded-full text-accent-text"><Crown size={36} weight="duotone" /></span>
            <p data-name="store.pro-title" className="m-0 font-heading text-h3 font-bold">{t('uiProTitle')}</p>
            <p data-name="store.pro-price" className="m-0 font-heading text-xl font-black text-accent-text">{t('uiProPrice', { stars: PRO_SUBSCRIPTION.stars })}</p>
            <p data-name="store.pro-body" className="glass-chip m-0 flex w-full items-start gap-3 rounded-(--radius-base) p-3 text-start"><span aria-hidden className="mt-0.5 shrink-0 text-success"><CheckCircle size={22} weight="duotone" /></span><span className="min-w-0">{t('uiProBody')}</span></p>
            <Button name="store.pro-subscribe-button" variant="accent" trailing="star" onClick={() => navigate('/pro')}>{t('uiProSubscribe')}</Button>
          </section>
        )}
      </Screen>
      <Sheet name="store.purchase-sheet" glass open={pack !== null} onOpenChange={(o) => { if (!o) setPack(null); }} title={t('uiPurchaseTitle')} description={t('uiPurchaseNote')}>
        {pack && (<>
          <div data-name="store.purchase-card" className="glass-panel flex items-center gap-3 p-4">
            <span aria-hidden data-name="store.purchase-icon" className="gold-disc flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-accent-text"><Sparkle size={26} weight="duotone" /></span>
            <span data-name="store.purchase-points" className="min-w-0 flex-1 font-heading text-lg font-bold">{t('uiPackPoints', { n: pack.points })}</span>
            <span data-name="store.purchase-stars" className="shrink-0 font-heading text-lg font-black text-accent-text">{pack.stars} ⭐</span>
          </div>
          <dl className="m-0 flex flex-col gap-2 p-0 text-sm">
            <div data-name="store.purchase-balance-now" className="glass-chip flex items-center justify-between gap-3 rounded-(--radius-base) px-4 py-3"><dt className="text-muted">{t('uiBalanceNow')}</dt><dd className="m-0 font-semibold">{t('uiBalance', { n: current })}</dd></div>
            <div data-name="store.purchase-balance-after" className="glass-chip flex items-center justify-between gap-3 rounded-(--radius-base) px-4 py-3"><dt className="text-muted">{t('uiBalanceAfter')}</dt><dd className="m-0 font-heading font-black text-accent-text">{t('uiBalance', { n: current + pack.points })}</dd></div>
          </dl>
          <p data-name="store.purchase-refund-note" className="m-0 text-sm text-muted">{t('uiPurchaseRefundNote', { d: REFUND_WINDOW_DAYS })}</p>
          <Button name="store.pay-button" variant="accent" busy={buy.isPending} onClick={() => { if (!buy.isPending) buy.mutate(pack.id); }}>{t('uiPay')}: {t('uiPurchaseLine', { points: pack.points, stars: pack.stars })}</Button>
        </>)}
      </Sheet>
    </>
  );
}
