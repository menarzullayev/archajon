import { useMutation, useQueryClient } from '@tanstack/react-query';
import { unwrap } from '../../api/client.ts';
import { api } from '../../api/index.ts';
import { useI18n } from '../../i18n/index.tsx';
import { haptic } from '../../telegram/index.ts';
import { useToast } from '../../ui/Toast.tsx';

export type Letter = { id: number; opened: boolean; hintLetter: string | null; createdAt: string; body?: string; authorName?: string | null; hintWords?: string[] };

/** Local date text; '' for a value the device cannot read, so one bad date never breaks a row. */
export function fmtDate(lang: string, iso: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat(lang, opts).format(d);
}

/** Unlock (paid, early opening), soft delete and restore for one letter. Each success refreshes the box; unlock also refreshes the balance. */
export function useLetterActions() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const refresh = () => qc.invalidateQueries({ queryKey: ['letters'] });
  const unlock = useMutation({
    mutationFn: (id: number) => unwrap(api.POST('/v1/letters/{id}/unlock', { params: { path: { id } } })),
    onSuccess: async () => { haptic.notify('success'); toast(t('uiLetterOpened'), 'success'); await refresh(); await qc.invalidateQueries({ queryKey: ['me', 'balance'] }); },
    onError: () => toast(t('uiPayFailed'), 'error'),
  });
  const del = useMutation({
    mutationFn: (id: number) => unwrap(api.DELETE('/v1/letters/{id}', { params: { path: { id } } })),
    onSuccess: refresh,
    onError: () => toast(t('uiErrorTitle'), 'error'),
  });
  const restore = useMutation({
    mutationFn: (id: number) => unwrap(api.POST('/v1/letters/{id}/restore', { params: { path: { id } } })),
    onSuccess: async () => { toast(t('uiLetterRestored'), 'success'); await refresh(); },
    onError: () => toast(t('uiErrorTitle'), 'error'),
  });
  return { unlock, del, restore };
}
