import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { unwrap } from '../api/client.ts';
import { ApiFailure, errorView } from '../api/errors.ts';
import { api } from '../api/index.ts';
import { useI18n } from '../i18n/index.tsx';
import { haptic } from '../telegram/index.ts';
import { Button } from '../ui/Button.tsx';
import { Card } from '../ui/Card.tsx';
import { useToast } from '../ui/Toast.tsx';

export interface Removed { id: number; name: string }

/** Codes after which a restore can never work (so the entry goes away); anything else (offline, rate limit) keeps it for a retry. */
const GONE = new Set(['RESTORE_EXPIRED', 'NOT_FOUND', 'FORBIDDEN', 'REMOVED_BY_MODERATION']);

/** Owner only (the API gives guess ids to the tree owner alone): delete one guess after a confirm step (DELETE /v1/guesses/{id}). */
export function DeleteGuess({ id, name, onDeleted }: { id: number; name: string; onDeleted: (r: Removed) => void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const del = useMutation({
    mutationFn: () => unwrap(api.DELETE('/v1/guesses/{id}', { params: { path: { id } } })),
    onSuccess: async () => { haptic.notify('success'); await qc.invalidateQueries({ queryKey: ['trees'] }); onDeleted({ id, name }); },
    onError: () => haptic.notify('error'),
  });
  if (!asking) return <Button name="owner-guess.delete-button" variant="ghost" icon="close" onClick={() => setAsking(true)}>{t('uiGuessDelete')}</Button>;
  return (
    <div data-name="owner-guess.delete-ask" className="flex flex-col gap-2">
      <p data-name="owner-guess.delete-text" className="m-0">{t('uiGuessDeleteAsk', { name })}</p>
      {del.error && <p role="alert" data-name="owner-guess.delete-error" className="m-0 text-danger">{t(errorView(del.error).body)}</p>}
      <Button name="owner-guess.delete-confirm-button" variant="accent" busy={del.isPending} onClick={() => { if (!del.isPending) del.mutate(); }}>{t('uiConfirm')}</Button>
      <Button name="owner-guess.delete-cancel-button" variant="ghost" disabled={del.isPending} onClick={() => { del.reset(); setAsking(false); }}>{t('uiCancel')}</Button>
    </div>
  );
}

/** Guesses deleted in this visit, each with a Restore button (POST /v1/guesses/{id}/restore); the API decides whether the window is still open. */
export function RemovedGuesses({ items, onRestored }: { items: Removed[]; onRestored: (id: number) => void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const restore = useMutation({
    mutationFn: (r: Removed) => unwrap(api.POST('/v1/guesses/{id}/restore', { params: { path: { id: r.id } } })),
    onSuccess: async (_d, r) => { haptic.notify('success'); toast(t('uiGuessRestored'), 'success'); onRestored(r.id); await qc.invalidateQueries({ queryKey: ['trees'] }); },
    onError: (e, r) => { haptic.notify('error'); toast(t(errorView(e).body), 'error'); if (e instanceof ApiFailure && GONE.has(e.code)) onRestored(r.id); },
  });
  if (items.length === 0) return null;
  return (
    <ul data-name="owner-guess.removed-list" className="m-0 flex flex-col gap-2 p-0">
      {items.map((r) => (
        <li key={r.id} className="list-none">
          <Card name="owner-guess.removed-card" tone="outline" className="flex items-center justify-between gap-3 p-3">
            <span data-name="owner-guess.removed-text" className="min-w-0 flex-1 truncate">{t('uiGuessDeleted', { name: r.name })}</span>
            <Button name="owner-guess.restore-button" variant="text" busy={restore.isPending && restore.variables?.id === r.id} disabled={restore.isPending} onClick={() => restore.mutate(r)} className="!w-auto">{t('uiGuessRestore')}</Button>
          </Card>
        </li>
      ))}
    </ul>
  );
}
