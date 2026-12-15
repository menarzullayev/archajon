import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { POINT_COSTS } from '@archajon/shared/prices';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { unwrap } from '../api/client.ts';
import { lettersQuery } from '../api/hooks.ts';
import { api } from '../api/index.ts';
import { useI18n } from '../i18n/index.tsx';
import { haptic } from '../telegram/index.ts';
import { Button } from '../ui/Button.tsx';
import { Authed, Back, Q } from '../ui/Authed.tsx';
import { Card } from '../ui/Card.tsx';
import { Icon } from '../ui/icons.tsx';
import { Nav } from '../ui/Nav.tsx';
import { Screen } from '../ui/Screen.tsx';
import { EmptyState, ErrorState } from '../ui/States.tsx';
import { useToast } from '../ui/Toast.tsx';

type Letter = { id: number; opened: boolean; hintLetter: string | null; createdAt: string; body?: string; authorName?: string };

/** Stitch 39 + 40: letters left on my tree. Sealed ones open on New Year, or now for points (POST /v1/letters/{id}/unlock). */
export function Letters() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ ...lettersQuery(api) });
  const unlock = useMutation({
    mutationFn: (id: number) => unwrap(api.POST('/v1/letters/{id}/unlock', { params: { path: { id } } })),
    onSuccess: async () => { haptic.notify('success'); toast(t('uiLetterOpened'), 'success'); await qc.invalidateQueries({ queryKey: ['letters'] }); await qc.invalidateQueries({ queryKey: ['me', 'balance'] }); },
    onError: () => toast(t('uiPayFailed'), 'error'),
  });
  const del = useMutation({
    mutationFn: (id: number) => unwrap(api.DELETE('/v1/letters/{id}', { params: { path: { id } } })),
    onSuccess: async () => { toast(t('uiLetterDeleted'), 'success'); await qc.invalidateQueries({ queryKey: ['letters'] }); },
    onError: () => toast(t('uiErrorTitle'), 'error'),
  });
  return (
    <Authed>
      <Screen title={t('uiLettersTitle')} hint={t('uiLettersHint')}>
        <Q q={q} rows={3}>{(d) => {
          const letters = d.letters as Letter[];
          if (letters.length === 0) return <EmptyState text={t('uiLettersEmpty')} />;
          return (
            <ul className="m-0 flex flex-col gap-3 p-0">
              {letters.map((l) => (
                <li key={l.id} className="list-none">
                  <Card tone={l.opened ? 'surface' : 'raised'} className="flex flex-col gap-2">
                    {l.opened && l.body !== undefined ? (
                      <>
                        <p className="m-0 flex items-center gap-2 text-sm font-semibold text-accent-text"><Icon name="mail" size={18} />{t('uiLetterFrom', { name: l.authorName ?? '' })}</p>
                        <p className="m-0 whitespace-pre-wrap break-words">{l.body}</p>
                        <Button variant="text" icon="close" disabled={del.isPending} onClick={() => del.mutate(l.id)}>{t('uiDelete')}</Button>
                      </>
                    ) : (
                      <>
                        <p className="m-0 flex items-center gap-2"><Icon name="lock" size={18} className="text-muted" />{t('uiLetterLocked', { l: l.hintLetter ?? '?' })}</p>
                        <Button variant="ghost" disabled={unlock.isPending} onClick={() => unlock.mutate(l.id)}>{t('uiLetterUnlock', { n: POINT_COSTS.letter_unlock })}</Button>
                      </>
                    )}
                  </Card>
                </li>
              ))}
            </ul>
          );
        }}</Q>
      </Screen>
      <Nav />
    </Authed>
  );
}

/** Stitch 29 + 41: write a wish to someone's tree (POST /v1/trees/{id}/letters). */
export function WriteLetter() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const id = useParams().treeId ?? '';
  const [text, setText] = useState('');
  const send = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/trees/{id}/letters', { params: { path: { id } }, body: { body: text.trim() } })),
    onSuccess: () => { haptic.notify('success'); toast(t('uiWishSent'), 'success'); navigate(`/g/${id}`, { replace: true }); },
  });
  const ok = text.trim().length >= 1 && text.trim().length <= 500;
  if (send.error) return <ErrorState error={send.error} onRetry={() => send.reset()} />;
  return (
    <Authed>
      <Back to={`/g/${id}`} />
      <Screen title={t('uiWriteWish')} hint={t('uiWishHint')} footer={<Button variant="accent" icon="mail" disabled={!ok || send.isPending} onClick={() => send.mutate()}>{t('uiSend')}</Button>}>
        <label htmlFor="wish" className="font-semibold">{t('uiWishLabel')}</label>
        <textarea id="wish" value={text} maxLength={500} rows={6} onChange={(e) => setText(e.target.value)} className="w-full resize-none rounded-(--radius-base) border border-primary bg-surface p-4 text-lg outline-none focus-visible:border-accent" />
        <p aria-hidden className="m-0 text-right text-sm text-muted">{[...text].length}/500</p>
      </Screen>
    </Authed>
  );
}
