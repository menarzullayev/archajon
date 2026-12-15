import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { POINT_PACKS, PRO_SUBSCRIPTION, REFUND_WINDOW_DAYS, SEND_POINTS_DAILY_LIMIT } from '@archajon/shared/prices';
import * as Radio from '@radix-ui/react-radio-group';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { unwrap } from '../api/client.ts';
import { ApiFailure, errorView } from '../api/errors.ts';
import { balanceQuery, entitlementsQuery } from '../api/hooks.ts';
import { api } from '../api/index.ts';
import { payInvoice, type PayResult } from '../flows/share.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Key } from '../i18n/translate.ts';
import { haptic } from '../telegram/index.ts';
import { Nav } from '../ui/Nav.tsx';
import { Authed, Back, Q } from '../ui/Authed.tsx';
import { Button } from '../ui/Button.tsx';
import { Card } from '../ui/Card.tsx';
import { Icon, type IconName } from '../ui/icons.tsx';
import { ChoiceRow, Field } from '../ui/Option.tsx';
import { Screen } from '../ui/Screen.tsx';
import { EmptyState, ErrorState, Skeleton } from '../ui/States.tsx';
import { useToast } from '../ui/Toast.tsx';

const PAY_MSG: Record<PayResult, Key> = { paid: 'uiPaid', cancelled: 'uiPayCancelled', failed: 'uiPayFailed', pending: 'uiPayPending' };

const LINKS: [string, IconName, Key][] = [['/store', 'store', 'uiStoreTitle'], ['/promo', 'sparkles', 'uiPromoTitle'], ['/send', 'share', 'uiSendTitle'], ['/refund', 'refresh', 'uiRefundTitle'], ['/pro', 'star', 'uiProTitle'], ['/transactions', 'clock', 'uiTxHistory']];

/** Stitch 48: balance and the money actions. The history is /transactions. */
export function Wallet() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const q = useQuery({ ...balanceQuery(api) });
  return (
    <Authed>
      <Back />
      <Screen title={t('uiWalletTitle')}>
        <Q q={q}>{(b) => <Card tone="raised" className="flex items-center gap-3"><span aria-hidden className="flex h-12 w-12 items-center justify-center rounded-full bg-accent text-accent-ink"><Icon name="star" /></span><p className="m-0 font-heading text-h3 font-bold">{t('uiBalance', { n: b.balance })}</p></Card>}</Q>
        <ul className="m-0 flex flex-col gap-2 p-0">
          {LINKS.map(([to, icon, k]) => <li key={to} className="list-none"><Button variant="ghost" icon={icon} onClick={() => navigate(to)}>{t(k)}</Button></li>)}
        </ul>
      </Screen>
      <Nav />
    </Authed>
  );
}

/** Stitch 51 (POST /v1/me/promo). */
export function Promo() {
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const [code, setCode] = useState('');
  const apply = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/me/promo', { body: { code: code.trim() } })),
    onSuccess: async (r) => { haptic.notify(r.duplicate ? 'warning' : 'success'); toast(t(r.duplicate ? 'uiPromoDup' : 'uiPromoDone', { n: r.balance }), r.duplicate ? 'error' : 'success'); setCode(''); await qc.invalidateQueries({ queryKey: ['me', 'balance'] }); },
    onError: () => { haptic.notify('error'); toast(t('uiErrorTitle'), 'error'); },
  });
  return (
    <Authed>
      <Back to="/wallet" />
      <Screen title={t('uiPromoTitle')} footer={<Button variant="accent" disabled={code.trim().length < 2 || apply.isPending} onClick={() => apply.mutate()}>{t('uiPromoApply')}</Button>}>
        <Field id="promo" label={t('uiPromoLabel')} value={code} maxLength={40} autoCapitalize="characters" autoComplete="off" onChange={(e) => setCode(e.target.value)} />
        {apply.error && <ErrorLine e={apply.error} />}
      </Screen>
    </Authed>
  );
}

/** Stitch 52 (POST /v1/me/transfers). The idempotency key is made once per form, so a double tap or a retry never sends twice. */
export function SendPoints() {
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [key] = useState(() => `send-${crypto.randomUUID()}`);
  const toId = Number(to), n = Number(amount);
  const ok = Number.isInteger(toId) && toId > 0 && Number.isInteger(n) && n >= 1 && n <= SEND_POINTS_DAILY_LIMIT;
  const send = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/me/transfers', { body: { toUserId: toId, amount: n, key } })),
    onSuccess: async (r) => { haptic.notify('success'); toast(t('uiSendDone', { n: r.balance }), 'success'); await qc.invalidateQueries({ queryKey: ['me', 'balance'] }); },
  });
  return (
    <Authed>
      <Back to="/wallet" />
      <Screen title={t('uiSendTitle')} footer={<Button variant="accent" icon="share" disabled={!ok || send.isPending || send.isSuccess} onClick={() => send.mutate()}>{t('uiSend')}</Button>}>
        <Field id="to" label={t('uiRecipientId')} inputMode="numeric" value={to} onChange={(e) => setTo(e.target.value.replace(/\D/g, ''))} />
        <Field id="amount" label={t('uiAmount')} hint={t('uiSendLimit', { n: SEND_POINTS_DAILY_LIMIT })} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} />
        {send.error && <ErrorLine e={send.error} />}
      </Screen>
    </Authed>
  );
}

/** Stitch 50: the person picks one of their own paid, not yet refunded packs (GET /v1/me/payments) and asks for it back (POST /v1/me/refund-requests by payment id; no charge id is typed or shown). */
export function Refund() {
  const { t } = useI18n();
  const toast = useToast();
  const q = useQuery({ queryKey: ['me', 'payments'], queryFn: () => unwrap(api.GET('/v1/me/payments', { params: { query: { limit: 20 } } })) });
  const [paymentId, setPaymentId] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const send = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/me/refund-requests', { body: { paymentId: Number(paymentId), ...(reason.trim() ? { reason: reason.trim() } : {}) } })),
    onSuccess: () => { haptic.notify('success'); toast(t('uiRefundSent'), 'success'); void q.refetch(); },
    onError: () => haptic.notify('error'),
  });
  // the keyboard covers the lower half: bring the field into view once it has finished opening
  const reveal = (e: React.FocusEvent<HTMLInputElement>) => { const el = e.currentTarget; setTimeout(() => el.scrollIntoView({ block: 'center', behavior: 'smooth' }), 350); };
  return (
    <Authed>
      <Back to="/wallet" />
      <Screen title={t('uiRefundTitle')} hint={t('uiRefundHint', { d: REFUND_WINDOW_DAYS })} footer={<Button variant="accent" disabled={paymentId === null || send.isSuccess} busy={send.isPending} onClick={() => send.mutate()}>{t('uiSend')}</Button>}>
        <Q q={q}>{(r) => r.payments.length === 0 ? <p className="m-0 text-muted">{t('uiRefundNone')}</p> : (
          <Radio.Root value={paymentId ?? ''} onValueChange={setPaymentId} aria-label={t('uiRefundPick')} className="flex flex-col gap-2">
            <h2 className="text-h4">{t('uiRefundPick')}</h2>
            {r.payments.map((p) => (
              <ChoiceRow key={p.id} value={String(p.id)} badge={p.requested ? <span className="text-sm text-muted">{t('uiRefundAsked')}</span> : undefined}>
                {p.points === null ? `${p.stars} ⭐` : t('uiPurchaseLine', { points: p.points, stars: p.stars })} · {new Date(p.createdAt).toLocaleDateString()}
              </ChoiceRow>
            ))}
          </Radio.Root>
        )}</Q>
        <Field id="reason" label={t('uiRefundReason')} value={reason} maxLength={500} onFocus={reveal} onChange={(e) => setReason(e.target.value)} />
        {send.error && <ErrorLine e={send.error} />}
      </Screen>
    </Authed>
  );
}

/** Stitch 45: Pro subscription (Stars invoice for item `pro`, cancel with DELETE /v1/me/subscription). */
export function Pro() {
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({ ...entitlementsQuery(api) });
  const buy = useMutation({
    mutationFn: async () => payInvoice((await unwrap(api.POST('/v1/invoices', { body: { itemId: PRO_SUBSCRIPTION.id } }))).link),
    onSuccess: async (r) => { toast(t(PAY_MSG[r]), r === 'paid' ? 'success' : 'error'); haptic.notify(r === 'paid' ? 'success' : 'warning'); await qc.invalidateQueries({ queryKey: ['me', 'entitlements'] }); },
    onError: () => toast(t('uiPayFailed'), 'error'),
  });
  const cancel = useMutation({
    mutationFn: () => unwrap(api.DELETE('/v1/me/subscription')),
    onSuccess: async (r) => { toast(t('uiProCancelled', { date: new Date(r.validUntil).toLocaleDateString() }), 'success'); await qc.invalidateQueries({ queryKey: ['me', 'entitlements'] }); },
    onError: () => toast(t('uiErrorTitle'), 'error'),
  });
  return (
    <Authed>
      <Back to="/wallet" />
      <Screen title={t('uiProTitle')} hint={t('uiProBody')}>
        <Q q={q}>{(e) => (
          <Card tone="raised" className="flex flex-col gap-3">
            <p className="m-0 font-heading text-h3 font-bold">{t('uiProPrice', { stars: PRO_SUBSCRIPTION.stars })}</p>
            {e.pro.active
              ? <><p className="m-0 flex items-center gap-2 font-semibold text-success"><Icon name="checkCircle" />{t('uiProActive')}</p><Button variant="ghost" disabled={cancel.isPending} onClick={() => cancel.mutate()}>{t('uiProCancel')}</Button></>
              : <Button variant="accent" trailing="star" busy={buy.isPending} onClick={() => { if (!buy.isPending) buy.mutate(); }}>{t('uiProSubscribe')}</Button>}
          </Card>
        )}</Q>
      </Screen>
    </Authed>
  );
}

function ErrorLine({ e }: { e: unknown }) {
  const { t } = useI18n();
  return <p role="alert" className="m-0 text-danger">{t(errorView(e).body)}</p>;
}

const TX_REASON: Record<string, Key> = {
  purchase_pack: 'uiTxPurchase', subscription_grant: 'uiTxPro', referral: 'uiTxReferral', signup_bonus: 'uiTxSignup', daily_marathon: 'uiTxReward', achievement: 'uiTxReward',
  promo_redeem: 'uiTxPromo', transfer_in: 'uiTxReceived', transfer_out: 'uiTxSent', refund: 'uiTxRefund', admin_adjust: 'uiTxAdmin', spend_letter_unlock: 'uiTxLetter',
  spend_design: 'uiTxSpent', spend_video: 'uiTxSpent', spend_ai_image: 'uiTxSpent', spend_ai_video: 'uiTxSpent', spend_retry: 'uiTxSpent',
};
/** Only the last 6 characters of a Telegram charge id are shown: enough to recognise a receipt, not enough to quote it. */
export const shortRef = (chargeId: string) => chargeId.slice(-6);
/** Stars of a pack purchase come from the price list (the API row carries points only). */
export const packStars = (reason: string, delta: number) => (reason === 'purchase_pack' ? POINT_PACKS.find((p) => p.points === delta)?.stars : undefined);

/** Stitch 49: points history (GET /v1/me/transactions, keyset: nextCursor of one page is the cursor of the next). */
export function Transactions() {
  const { t, lang } = useI18n();
  const q = useInfiniteQuery({
    queryKey: ['me', 'transactions'],
    initialPageParam: undefined as number | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/me/transactions', { params: { query: { limit: 20, ...(pageParam ? { cursor: pageParam } : {}) } } })),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    retry: (n, e) => !(e instanceof ApiFailure && e.status >= 400 && e.status < 500) && n < 2,
  });
  const rows = q.data?.pages.flatMap((p) => p.transactions) ?? [];
  const when = (iso: string) => new Date(iso).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' }); // device time zone
  if (q.isPending) return <Authed><Back to="/wallet" /><Screen title={t('uiTxHistory')}><Skeleton rows={5} /></Screen></Authed>;
  if (q.error && rows.length === 0) return <Authed><Back to="/wallet" /><ErrorState error={q.error} onRetry={() => void q.refetch()} /></Authed>;
  return (
    <Authed>
      <Back to="/wallet" />
      <Screen title={t('uiTxHistory')} hint={t('uiTxHint')}>
        {rows.length === 0 ? <EmptyState text={t('uiTxEmpty')} /> : (
          <ul className="m-0 flex flex-col gap-2 p-0">
            {rows.map((r) => {
              const stars = packStars(r.reason, r.delta);
              return (
                <li key={r.id} className="list-none">
                  <Card className="flex items-center justify-between gap-3 p-3">
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate font-semibold">{t(TX_REASON[r.reason] ?? 'uiTxOther')}</span>
                      <span className="text-sm text-muted">{when(r.createdAt)}</span>
                      {r.chargeId && <span className="text-sm text-muted">{t('uiTxRef', { ref: shortRef(r.chargeId) })}</span>}
                    </span>
                    <span className="flex shrink-0 flex-col items-end">
                      <span className={`font-heading font-bold ${r.delta > 0 ? 'text-success' : 'text-ink'}`}>{r.delta > 0 ? '+' : '−'}{t('uiBalance', { n: Math.abs(r.delta) })}</span>
                      {stars !== undefined && <span className="text-sm text-muted">{stars} ⭐</span>}
                    </span>
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
        {q.error && <p role="alert" className="m-0 text-danger">{t(errorView(q.error).body)}</p>}
        {(q.hasNextPage || (q.error && rows.length > 0)) && <Button variant="ghost" busy={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>{q.error ? t('uiRetry') : t('uiTxMore')}</Button>}
      </Screen>
    </Authed>
  );
}
