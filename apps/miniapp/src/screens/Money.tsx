import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PRO_SUBSCRIPTION, REFUND_WINDOW_DAYS, SEND_POINTS_DAILY_LIMIT } from '@archajon/shared/prices';
import * as Radio from '@radix-ui/react-radio-group';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { unwrap } from '../api/client.ts';
import { errorView } from '../api/errors.ts';
import { balanceQuery, entitlementsQuery } from '../api/hooks.ts';
import { api } from '../api/index.ts';
import { payInvoice, type PayResult } from '../flows/share.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Key } from '../i18n/translate.ts';
import { haptic } from '../telegram/index.ts';
import { Authed, Back, Q } from '../ui/Authed.tsx';
import { Button } from '../ui/Button.tsx';
import { Card } from '../ui/Card.tsx';
import { Icon, type IconName } from '../ui/icons.tsx';
import { ChoiceRow, Field } from '../ui/Option.tsx';
import { Screen } from '../ui/Screen.tsx';
import { useToast } from '../ui/Toast.tsx';

const PAY_MSG: Record<PayResult, Key> = { paid: 'uiPaid', cancelled: 'uiPayCancelled', failed: 'uiPayFailed', pending: 'uiPayPending' };

const LINKS: [string, IconName, Key][] = [['/store', 'store', 'uiStoreTitle'], ['/promo', 'sparkles', 'uiPromoTitle'], ['/send', 'share', 'uiSendTitle'], ['/refund', 'refresh', 'uiRefundTitle'], ['/pro', 'star', 'uiProTitle']];

/** Stitch 48: balance and the money actions. A transaction list needs an API route that does not exist yet (API-GAPS.md #13). */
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
