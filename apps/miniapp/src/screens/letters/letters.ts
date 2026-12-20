import { useMutation, useQueryClient } from '@tanstack/react-query';
import { unwrap } from '../../api/client.ts';
import { api } from '../../api/index.ts';
import { useI18n } from '../../i18n/index.tsx';
import { haptic } from '../../telegram/index.ts';
import { useToast } from '../../ui/Toast.tsx';

export type Letter = { id: number; opened: boolean; hintLetter: string | null; createdAt: string; body?: string; authorName?: string | null; hintWords?: string[] };

/** Short month names for languages some WebViews ship without ICU data for (they print "M12 14" instead of a month). */
const MONTHS: Record<string, readonly string[]> = {
  uz: ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avg', 'sen', 'okt', 'noy', 'dek'],
  kk: ['қаң.', 'ақп.', 'нау.', 'сәу.', 'мам.', 'мау.', 'шіл.', 'там.', 'қыр.', 'қаз.', 'қар.', 'жел.'],
  tg: ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'],
};

/** Local date text; '' for a value the device cannot read, so one bad date never breaks a row. */
export function fmtDate(lang: string, iso: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const text = new Intl.DateTimeFormat(lang, opts).format(d);
  const months = MONTHS[lang];
  if (!months || !/\bM\d{1,2}\b/.test(text)) return text;
  // the engine has no month names for this language: day, our month name, the year and time when they were asked for
  const year = opts.year !== undefined || opts.dateStyle !== undefined ? ` ${d.getFullYear()}` : '';
  const time = opts.timeStyle !== undefined || opts.hour !== undefined ? `, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : '';
  return `${d.getDate()} ${months[d.getMonth()]}${year}${time}`;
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
