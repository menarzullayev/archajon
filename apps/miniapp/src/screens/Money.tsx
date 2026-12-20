import '../styles/lazy.css';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowCounterClockwise, ArrowDownLeft, ArrowUpRight, CheckCircle, ClockCounterClockwise, Crown, PaperPlaneTilt, Storefront, Ticket, type Icon as PhosphorIcon } from '@phosphor-icons/react';
import { POINT_PACKS, PRO_SUBSCRIPTION, REFUND_WINDOW_DAYS, SEND_POINTS_DAILY_LIMIT } from '@archajon/shared/prices';
import { Radio } from '../ui/Radio.tsx';
import { useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router';
import { unwrap } from '../api/client.ts';
import { ApiFailure, errorView } from '../api/errors.ts';
import { balanceQuery, entitlementsQuery } from '../api/hooks.ts';
import { api } from '../api/index.ts';
import { payInvoice, type PayResult } from '../flows/share.ts';
import { formatDate, formatDateTime } from '../i18n/format.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Key } from '../i18n/translate.ts';
import { haptic } from '../telegram/index.ts';
import { sfx } from '../audio/sfx.ts';
import { Authed, Back, Q } from '../ui/Authed.tsx';
import { BalanceHero } from '../ui/BalanceHero.tsx';
import { Button } from '../ui/Button.tsx';
import { Icon } from '../ui/icons.tsx';
import { Field } from '../ui/Option.tsx';
import { Screen } from '../ui/Screen.tsx';
import { ErrorState, Skeleton } from '../ui/States.tsx';
import { useToast } from '../ui/Toast.tsx';

const PAY_MSG: Record<PayResult, Key> = { paid: 'uiPaid', cancelled: 'uiPayCancelled', failed: 'uiPayFailed', pending: 'uiPayPending' };

/** Each row or tile comes in a little after the one above (capped, so a long list does not wait). */
const rowIn = (i: number): CSSProperties => ({ animationDelay: `${Math.min(i, 6) * 60}ms` });

/** The wallet's quick actions, in the order the e2e helpers count them (store first, history last). The first one is the gold action
 *  (points are bought in the store, its label is the existing "Sotib olish"); the store and the history are wide rows, the rest tiles. */
const LINKS: [string, PhosphorIcon, Key][] = [['/store', Storefront, 'uiBuy'], ['/promo', Ticket, 'uiPromoTitle'], ['/send', PaperPlaneTilt, 'uiSendTitle'], ['/refund', ArrowCounterClockwise, 'uiRefundTitle'], ['/pro', Crown, 'uiProTitle'], ['/transactions', ClockCounterClockwise, 'uiTxHistory']];
const WIDE = new Set(['/store', '/transactions']);

/** The gold disc with a Phosphor duotone icon: the head of a form on the points screens (owner decision 36, Tungi sehr). */
function GoldIcon({ icon: Glyph, name }: { icon: PhosphorIcon; name: string }) {
  return (
    <span aria-hidden data-name={name} className="gold-disc flex h-16 w-16 shrink-0 items-center justify-center rounded-full text-accent-text">
      <Glyph size={32} weight="duotone" />
    </span>
  );
}

/** Stitch 48: balance and the money actions. The history is /transactions. */
export function Wallet() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const q = useQuery({ ...balanceQuery(api) });
  const ent = useQuery({ ...entitlementsQuery(api) });
  return (
    <Authed>
      <Back />
      <Screen name="wallet" title={t('uiWalletTitle')}>
        <Q q={q}>{(b) => (<>
          <BalanceHero name="wallet.balance" balance={b.balance} />
          {b.balance === 0 && <button type="button" data-name="wallet.earn-link" onClick={() => navigate('/store')} className="press self-start font-semibold text-accent-text">{t('uiWalletEarnLink')}</button>}
        </>)}</Q>
        <ul data-name="wallet.links" className="m-0 grid grid-cols-2 gap-3 p-0">
          {LINKS.map(([to, Glyph, k], i) => {
            const wide = WIDE.has(to);
            const gold = to === '/store';
            return (
              <li key={to} className={`page-in list-none ${wide ? 'col-span-2' : ''}`} style={rowIn(i)}>
                <Button name={`wallet.link-${to.slice(1)}`} variant={gold ? 'accent' : 'ghost'} className={`${gold ? '' : 'glass-chip'} ${wide ? '' : '!min-h-24 !px-3 !py-4'}`} onClick={() => navigate(to)}>
                  {/* Button wraps its children in one block: the icon and the label sit in their own flex box (a row when wide, a column in a tile) */}
                  <span className={`flex min-w-0 items-center gap-3 ${wide ? '' : 'flex-col'}`}>
                    <span aria-hidden className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${gold ? 'bg-accent-ink/15' : 'gold-disc text-accent-text'}`}><Glyph size={24} weight="duotone" /></span>
                    <span className="min-w-0">{to === '/pro' ? t(ent.data?.pro.active ? 'uiProManage' : 'uiProBuy') : t(k)}</span>
                  </span>
                </Button>
              </li>
            );
          })}
        </ul>
      </Screen>
    </Authed>
  );
}

/** Stitch 51 (POST /v1/me/promo). */
export function Promo() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [code, setCode] = useState('');
  // the result stays on screen as a row (the same text the old toast carried), so it can be read again
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const apply = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/me/promo', { body: { code: code.trim() } })),
    onSuccess: async (r) => { haptic.notify(r.duplicate ? 'warning' : 'success'); setResult({ ok: !r.duplicate, text: t(r.duplicate ? 'uiPromoDup' : 'uiPromoDone', { n: r.balance }) }); setCode(''); await qc.invalidateQueries({ queryKey: ['me', 'balance'] }); },
    onError: (e) => { haptic.notify('error'); setResult(e instanceof ApiFailure && e.code === 'PROMO_INVALID' ? { ok: false, text: t('uiPromoInvalid') } : null); },
  });
  return (
    <Authed>
      <Back to="/wallet" />
      <Screen name="promo" title={t('uiPromoTitle')} footer={<Button name="promo.apply-button" variant="accent" disabled={code.trim().length < 2 || apply.isPending} onClick={() => apply.mutate()}>{t('uiPromoApply')}</Button>}>
        <section data-name="promo.panel" className="glass-panel flex flex-col items-center gap-4 p-4">
          <GoldIcon name="promo.icon" icon={Ticket} />
          <div className="flex w-full flex-col"><Field name="promo.code-input" id="promo" label={t('uiPromoLabel')} value={code} maxLength={40} autoCapitalize="characters" autoComplete="off" onChange={(e) => { setCode(e.target.value); setResult(null); }} /></div>
        </section>
        {apply.error && !result && <ErrorLine name="promo.error" e={apply.error} />}
        {result && <p role="status" data-name="promo.result" className={`glass-panel m-0 flex items-center gap-2 p-3 font-semibold ${result.ok ? 'text-success' : 'text-muted'}`}><span aria-hidden><Icon name={result.ok ? 'checkCircle' : 'alert'} /></span>{result.text}</p>}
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
  const toId = Number(to), n = Number(amount) || 0;
  const ok = Number.isInteger(toId) && toId > 0 && Number.isInteger(n) && n >= 1 && n <= SEND_POINTS_DAILY_LIMIT;
  const send = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/me/transfers', { body: { toUserId: toId, amount: n, key } })),
    onSuccess: async (r) => { haptic.notify('success'); toast(t('uiSendDone', { n: r.balance }), 'success'); await qc.invalidateQueries({ queryKey: ['me', 'balance'] }); },
  });
  return (
    <Authed>
      <Back to="/wallet" />
      <Screen name="send" title={t('uiSendTitle')} footer={<Button name="send.send-button" variant="accent" icon="share" disabled={!ok || send.isPending || send.isSuccess} onClick={() => send.mutate()}>{t('uiSend')}</Button>}>
        <section data-name="send.panel" className="glass-panel flex flex-col items-center gap-4 p-4">
          <GoldIcon name="send.icon" icon={PaperPlaneTilt} />
          <div className="flex w-full flex-col gap-4">
            <Field name="send.to-input" id="to" label={t('uiRecipientId')} inputMode="numeric" value={to} onChange={(e) => setTo(e.target.value.replace(/\D/g, ''))} />
            <div className="flex items-end gap-2">
              <StepBtn name="send.step-down-button" label={t('uiSendStepDown')} sign="−" disabled={n <= 1} onClick={() => setAmount(String(Math.max(1, n - 1)))} />
              <div className="min-w-0 flex-1"><Field name="send.amount-input" id="amount" label={t('uiAmount')} hint={t('uiSendLimit', { n: SEND_POINTS_DAILY_LIMIT })} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} /></div>
              <StepBtn name="send.step-up-button" label={t('uiSendStepUp')} sign="+" disabled={n >= SEND_POINTS_DAILY_LIMIT} onClick={() => setAmount(String(Math.min(SEND_POINTS_DAILY_LIMIT, Math.max(1, n + 1))))} />
            </div>
            <div className="flex flex-wrap gap-2">
              {QUICK_AMOUNTS.map((v) => <button key={v} type="button" data-name="send.quick-button" aria-pressed={n === v} onClick={() => setAmount(String(v))} className={n === v ? 'press min-h-12 rounded-full bg-accent px-4 text-sm font-semibold text-accent-ink' : 'glass-chip press min-h-12 rounded-full px-4 text-sm font-semibold text-ink'}>{t('uiBalance', { n: v })}</button>)}
            </div>
          </div>
        </section>
        {send.error && <ErrorLine name="send.error" e={send.error} />}
      </Screen>
    </Authed>
  );
}

/** Stitch 50: the person picks one of their own paid, not yet refunded packs (GET /v1/me/payments) and asks for it back (POST /v1/me/refund-requests by payment id; no charge id is typed or shown). */
export function Refund() {
  const { t, lang } = useI18n();
  const toast = useToast();
  const q = useQuery({ queryKey: ['me', 'payments'], queryFn: () => unwrap(api.GET('/v1/me/payments', { params: { query: { limit: 20 } } })) });
  const [paymentId, setPaymentId] = useState<string | null>(null);
  const none = q.data !== undefined && q.data.payments.length === 0;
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
      <Screen name="refund" title={t('uiRefundTitle')} hint={t('uiRefundHint', { d: REFUND_WINDOW_DAYS })} footer={none ? undefined : <Button name="refund.send-button" variant="accent" disabled={paymentId === null || send.isSuccess} busy={send.isPending} onClick={() => send.mutate()}>{t('uiSend')}</Button>}>
        <Q q={q}>{(r) => r.payments.length === 0 ? <section data-name="refund.empty" className="glass-panel p-4"><p data-name="refund.empty-text" className="m-0 text-muted">{t('uiRefundNoneNow')}</p></section> : (
          <Radio.Root value={paymentId ?? ''} onValueChange={setPaymentId} aria-label={t('uiRefundPick')} data-name="refund.payments" className="flex flex-col gap-2">
            <h2 data-name="refund.pick-title" className="text-h4">{t('uiRefundPick')}</h2>
            {r.payments.map((p) => (
              // the frosted pick row of the guess options: the picked one turns gold (lazy.css .guess-option)
              <Radio.Item key={p.id} value={String(p.id)} data-name="refund.payment-button" className="guess-option press flex min-h-option w-full items-center gap-3 rounded-(--radius-base) px-4 py-3 text-start">
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-semibold">{p.points === null ? `${p.stars} ⭐` : t('uiPurchaseLine', { points: p.points, stars: p.stars })} · {formatDateTime(p.createdAt, lang)}</span>
                  {p.requested && <span data-name="refund.payment-asked" className="text-sm text-muted">{t('uiRefundAsked')}</span>}
                </span>
                <Radio.Indicator aria-hidden className="shrink-0 text-accent-text"><CheckCircle size={24} weight="duotone" /></Radio.Indicator>
              </Radio.Item>
            ))}
          </Radio.Root>
        )}</Q>
        {!none && <section data-name="refund.reason-panel" className="glass-panel p-4"><Field name="refund.reason-input" id="reason" label={t('uiRefundReason')} value={reason} maxLength={500} onFocus={reveal} onChange={(e) => setReason(e.target.value)} /></section>}
        {send.error && <ErrorLine name="refund.error" e={send.error} />}
      </Screen>
    </Authed>
  );
}

/** Stitch 45: Pro subscription (Stars invoice for item `pro`, cancel with DELETE /v1/me/subscription). */
export function Pro() {
  const { t, lang } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({ ...entitlementsQuery(api) });
  const buy = useMutation({
    mutationFn: async () => payInvoice((await unwrap(api.POST('/v1/invoices', { body: { itemId: PRO_SUBSCRIPTION.id } }))).link),
    onSuccess: async (r) => { if (r === 'paid') sfx.purchase(); toast(t(PAY_MSG[r]), r === 'paid' ? 'success' : 'error'); haptic.notify(r === 'paid' ? 'success' : 'warning'); await qc.invalidateQueries({ queryKey: ['me', 'entitlements'] }); },
    onError: () => toast(t('uiPayFailed'), 'error'),
  });
  const cancel = useMutation({
    mutationFn: () => unwrap(api.DELETE('/v1/me/subscription')),
    onSuccess: async (r) => { toast(t('uiProCancelled', { date: formatDate(r.validUntil, lang) }), 'success'); await qc.invalidateQueries({ queryKey: ['me', 'entitlements'] }); },
    onError: () => toast(t('uiErrorTitle'), 'error'),
  });
  return (
    <Authed>
      <Back to="/wallet" />
      <Screen name="pro" title={t('uiProTitle')}>
        <Q q={q}>{(e) => (
          <>
            <section data-name="pro.card" className="glass-panel flex flex-col items-center gap-3 p-5 text-center">
              <span aria-hidden data-name="pro.icon" className="gold-disc flex h-20 w-20 items-center justify-center rounded-full text-accent-text"><Crown size={44} weight="duotone" /></span>
              <p data-name="pro.price" className="m-0 font-heading text-2xl font-black text-accent-text">{t('uiProPrice', { stars: PRO_SUBSCRIPTION.stars })}</p>
            </section>
            {/* the benefit list: today the one benefit the product states (standard designs included) */}
            <ul data-name="pro.benefits" className="m-0 flex flex-col gap-2 p-0">
              <li data-name="pro.benefit" className="glass-panel page-in list-none flex items-start gap-3 p-4" style={rowIn(0)}><span aria-hidden className="mt-0.5 shrink-0 text-success"><CheckCircle size={24} weight="duotone" /></span><span className="min-w-0">{t('uiProBody')}</span></li>
            </ul>
            {e.pro.active
              ? <><p data-name="pro.active" className="glass-panel m-0 flex items-center gap-2 p-4 font-semibold text-success"><CheckCircle size={22} weight="duotone" aria-hidden />{t('uiProActive')}</p><Button name="pro.cancel-button" variant="ghost" className="glass-chip" disabled={cancel.isPending} onClick={() => cancel.mutate()}>{t('uiProCancel')}</Button></>
              : <Button name="pro.subscribe-button" variant="accent" trailing="star" busy={buy.isPending} onClick={() => { if (!buy.isPending) buy.mutate(); }}>{t('uiProSubscribe')}</Button>}
          </>
        )}</Q>
      </Screen>
    </Authed>
  );
}

function ErrorLine({ e, name }: { e: unknown; name: string }) {
  const { t } = useI18n();
  return <p role="alert" data-name={name} className="m-0 text-danger">{t(errorView(e).body)}</p>;
}

/** Stitch 52 quick amounts (all within SEND_POINTS_DAILY_LIMIT). */
const QUICK_AMOUNTS = [5, 10, 20, 50] as const;

/** Round −/+ button beside the amount field (48 px touch target, accessible name from `label`). */
function StepBtn({ name, label, sign, disabled, onClick }: { name: string; label: string; sign: string; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" data-name={name} aria-label={label} title={label} disabled={disabled} onClick={onClick} className="glass-chip press flex h-12 w-12 shrink-0 items-center justify-center rounded-full font-heading text-2xl font-bold text-ink disabled:opacity-40">
      <span aria-hidden>{sign}</span>
    </button>
  );
}

/** Stitch 51/52 filter-chip group for the history (aria-pressed chips, 48 px). */
const TX_FILTERS = ['all', 'in', 'out'] as const;
type TxFilter = (typeof TX_FILTERS)[number];
const TX_FILTER_KEY: Record<TxFilter, Key> = { all: 'uiTxFilterAll', in: 'uiTxFilterIn', out: 'uiTxFilterOut' };

const TX_REASON: Record<string, Key> = {
  purchase_pack: 'uiTxPurchase', subscription_grant: 'uiTxPro', referral: 'uiTxReferral', signup_bonus: 'uiTxSignup', daily_marathon: 'uiTxReward', achievement: 'uiTxReward',
  promo_redeem: 'uiTxPromo', transfer_in: 'uiTxReceived', transfer_out: 'uiTxSent', gift_hold: 'uiTxSent', gift_claim: 'uiTxReceived', gift_refund: 'uiTxRefund', refund: 'uiTxRefund', admin_adjust: 'uiTxAdmin', spend_letter_unlock: 'uiTxLetter',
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
  const [filter, setFilter] = useState<TxFilter>('all');
  const rows = q.data?.pages.flatMap((p) => p.transactions) ?? [];
  // filters the loaded rows by direction: delta > 0 is money in, delta < 0 is money out
  const shown = rows.filter((r) => filter === 'all' || (filter === 'in' ? r.delta > 0 : r.delta < 0));
  const when = (iso: string) => formatDateTime(iso, lang); // device time zone, 24-hour clock (decision 90)
  if (q.isPending) return <Authed><Back to="/wallet" /><Screen name="transactions-loading" title={t('uiTxHistory')}><Skeleton rows={5} /></Screen></Authed>;
  if (q.error && rows.length === 0) return <Authed><Back to="/wallet" /><ErrorState error={q.error} onRetry={() => void q.refetch()} /></Authed>;
  return (
    <Authed>
      <Back to="/wallet" />
      <Screen name="transactions" title={t('uiTxHistory')} hint={t('uiTxHint')}>
        {rows.length > 0 && (
          <div role="group" aria-label={t('uiTxHistory')} data-name="transactions.filters" className="glass-chip grid grid-cols-3 gap-1 rounded-full p-1">
            {TX_FILTERS.map((f) => <button key={f} type="button" data-name={`transactions.filter-${f}`} aria-pressed={filter === f} onClick={() => setFilter(f)} className={`press min-h-12 rounded-full px-2 font-heading text-sm font-bold ${filter === f ? 'bg-accent text-accent-ink' : 'text-muted'}`}>{t(TX_FILTER_KEY[f])}</button>)}
          </div>
        )}
        {rows.length === 0 ? <GlassEmpty name="transactions.empty" text={t('uiTxEmpty')} hint={t('uiTxEmptyHint')} /> : shown.length === 0 ? <GlassEmpty name="transactions.filter-empty" text={t('uiTxFilterEmpty')} /> : (
          <ul data-name="transactions.list" className="m-0 flex flex-col gap-2 p-0">
            {shown.map((r, i) => {
              const stars = packStars(r.reason, r.delta);
              const income = r.delta > 0;
              return (
                <li key={r.id} className="page-in list-none" style={rowIn(i)}>
                  <div data-name="transactions.item" className="glass-panel flex items-center gap-3 p-3">
                    <span aria-hidden className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${income ? 'gold-disc text-accent-text' : 'bg-surface-2 text-muted'}`}>
                      {income ? <ArrowDownLeft data-name="transactions.in-icon" size={22} weight="duotone" className="rtl:-scale-x-100" /> : <ArrowUpRight data-name="transactions.out-icon" size={22} weight="duotone" className="rtl:-scale-x-100" />}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span data-name="transactions.item-reason" className="truncate font-semibold">{t(TX_REASON[r.reason] ?? 'uiTxOther')}</span>
                      <span data-name="transactions.item-time" className="text-sm text-muted">{when(r.createdAt)}</span>
                      {r.chargeId && <span data-name="transactions.item-ref" className="text-sm text-muted">{t('uiTxRef', { ref: shortRef(r.chargeId) })}</span>}
                    </span>
                    <span className="flex shrink-0 flex-col items-end">
                      <span data-name="transactions.item-amount" className={`font-heading font-black ${income ? 'text-accent-text' : 'text-muted'}`}>{income ? '+' : '−'}{t('uiBalance', { n: Math.abs(r.delta) })}</span>
                      {stars !== undefined && <span data-name="transactions.item-stars" className="text-sm text-muted">{stars} ⭐</span>}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {q.error && <p role="alert" data-name="transactions.error" className="m-0 text-danger">{t(errorView(q.error).body)}</p>}
        {(q.hasNextPage || (q.error && rows.length > 0)) && <Button name="transactions.more-button" variant="ghost" className="glass-chip" busy={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>{q.error ? t('uiRetry') : t('uiTxMore')}</Button>}
      </Screen>
    </Authed>
  );
}

/** An empty history or filter: a glass card with the clock and the existing line. */
function GlassEmpty({ text, name, hint }: { text: string; name: string; hint?: string }) {
  return (
    <section data-name={name} className="glass-panel flex flex-col items-center gap-3 p-5 text-center">
      <ClockCounterClockwise data-name={`${name}-icon`} size={40} weight="duotone" aria-hidden className="text-accent-text" />
      <p data-name={`${name}-text`} className="m-0 text-muted">{text}</p>
      {hint && <p data-name={`${name}-hint`} className="m-0 text-center text-sm text-muted">{hint}</p>}
    </section>
  );
}
