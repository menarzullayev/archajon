import { useMutation } from '@tanstack/react-query';
import { CheckCircle, XCircle } from '@phosphor-icons/react';
import { POINT_PACKS } from '@archajon/shared/prices';
import { useState } from 'react';
import { unwrap } from '../api/client.ts';
import { api } from '../api/index.ts';
import { payInvoice, type PayResult } from '../flows/share.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Key } from '../i18n/translate.ts';
import { haptic } from '../telegram/index.ts';
import { Button } from '../ui/Button.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { useToast } from '../ui/Toast.tsx';

const LETTERS = 'ABCD';
interface Q { position: number; body: string; options: string[]; emojis?: string[] | null }
/** An option as the review names it: its emoji (playful questions) or its letter, then the text. */
const named = (q: Q, i: number) => `${q.emojis?.[i] ?? `${LETTERS[i]}.`} ${q.options[i] ?? ''}`;

/** Stitch 26 (night redesign 2026-12-20): every question with your answer and, when it was wrong, the right one, in frosted rows; the icon says right or wrong.
 *  Only shown when the API sent one correct answer per question. */
export function ReviewList({ questions, answers, correct }: { questions: Q[]; answers: (number | null)[]; correct: number[] }) {
  const { t } = useI18n();
  if (correct.length !== questions.length) return null;
  return (
    <section data-name="guess-review.section" aria-label={t('uiReviewTitle')} className="flex w-full flex-col gap-2 text-start">
      <h2 data-name="guess-review.title" className="font-heading text-base font-black">{t('uiReviewTitle')}</h2>
      <ol data-name="guess-review.list" className="m-0 flex list-none flex-col gap-2 p-0">
        {questions.map((q, i) => {
          const mine = answers[i], right = correct[i]!, ok = mine === right;
          return (
            <li key={q.position} data-name="guess-review.item" className="glass-chip flex gap-3 rounded-(--radius-base) p-3">
              {ok
                ? <CheckCircle data-name="guess-review.right-icon" size={24} weight="duotone" aria-hidden className="shrink-0 text-success" />
                : <XCircle data-name="guess-review.wrong-icon" size={24} weight="duotone" aria-hidden className="shrink-0 text-danger" />}
              <div className="min-w-0 flex-1">
                <p data-name="guess-review.question" className="m-0 font-semibold">{i + 1}. {q.body}</p>
                <p data-name="guess-review.mine" className="m-0 text-sm text-muted"><span className="sr-only">{ok ? t('uiCorrect') : t('uiWrong')}. </span>{mine != null && t('uiYourAnswer', { a: named(q, mine) })}</p>
                {!ok && <p data-name="guess-review.right" className="m-0 text-sm text-ink">{t('uiRightAnswer', { a: named(q, right) })}</p>}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

const PAY_MSG: Record<PayResult, Key> = { paid: 'uiPaid', cancelled: 'uiPayCancelled', failed: 'uiPayFailed', pending: 'uiPayPending' };

/** Stitch 47: gift a points pack to the tree's owner (POST /v1/invoices with treeId). */
export function GiftSheet({ treeId, open, onOpenChange }: { treeId: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const buy = useMutation({
    mutationFn: async (itemId: string) => payInvoice((await unwrap(api.POST('/v1/invoices', { body: { itemId, treeId } }))).link),
    onError: () => toast(t('uiPayFailed'), 'error'),
    onSuccess: (r) => { toast(t(PAY_MSG[r]), r === 'paid' ? 'success' : 'error'); haptic.notify(r === 'paid' ? 'success' : 'warning'); if (r === 'paid') onOpenChange(false); },
  });
  return (
    <Sheet name="guess-gift.sheet" open={open} onOpenChange={onOpenChange} title={t('uiGiftTitle')} description={t('uiGiftHint')}>
      <ul data-name="guess-gift.packs" className="m-0 grid grid-cols-2 gap-2 p-0">
        {POINT_PACKS.map((p) => (
          <li key={p.id} className="list-none">
            <Button name="guess-gift.pack-button" variant="ghost" disabled={buy.isPending} aria-label={t('uiPurchaseLine', { points: p.points, stars: p.stars })} onClick={() => buy.mutate(p.id)}>{t('uiPackPoints', { n: p.points })} · {p.stars} ⭐</Button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

const REASONS = [['spam', 'uiReasonSpam'], ['abuse', 'uiReasonAbuse'], ['sexual', 'uiReasonSexual'], ['other', 'uiReasonOther']] as const;

/** Report a tree (POST /v1/reports). */
export function ReportSheet({ treeId, open, onOpenChange }: { treeId: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [sent, setSent] = useState(false);
  const send = useMutation({
    mutationFn: (reason: (typeof REASONS)[number][0]) => unwrap(api.POST('/v1/reports', { body: { targetKind: 'tree', targetId: treeId, reason } })),
    onError: () => toast(t('uiErrorTitle'), 'error'),
    onSuccess: () => { setSent(true); toast(t('uiReportSent'), 'success'); onOpenChange(false); },
  });
  return (
    <Sheet name="guess-report.sheet" open={open} onOpenChange={onOpenChange} title={t('uiReport')}>
      <ul data-name="guess-report.reasons" className="m-0 flex flex-col gap-2 p-0">
        {REASONS.map(([r, k]) => <li key={r} className="list-none"><Button name="guess-report.reason-button" variant="ghost" disabled={send.isPending || sent} onClick={() => send.mutate(r)}>{t(k)}</Button></li>)}
      </ul>
    </Sheet>
  );
}
