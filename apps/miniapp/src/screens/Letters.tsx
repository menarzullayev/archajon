import { useMutation, useQuery } from '@tanstack/react-query';
import { POINT_COSTS } from '@archajon/shared/prices';
import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { unwrap } from '../api/client.ts';
import { lettersQuery, sentLettersQuery } from '../api/hooks.ts';
import { api } from '../api/index.ts';
import { useI18n } from '../i18n/index.tsx';
import { haptic } from '../telegram/index.ts';
import { Authed, Back, Q } from '../ui/Authed.tsx';
import { Button } from '../ui/Button.tsx';
import { Card } from '../ui/Card.tsx';
import { Icon } from '../ui/icons.tsx';
import { Nav } from '../ui/Nav.tsx';
import { Screen } from '../ui/Screen.tsx';
import { EmptyState, ErrorState } from '../ui/States.tsx';
import { useToast } from '../ui/Toast.tsx';
import { fmtDate, useLetterActions, type Letter } from './letters/letters.ts';

/** Stitch 39: the incoming box (Kelgan) and the sent tab. Sealed letters open on New Year, or now for points (POST /v1/letters/{id}/unlock). */
export function Letters() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const deleted = (useLocation().state as { deleted?: number } | null)?.deleted;
  const [tab, setTab] = useState<'in' | 'out'>('in');
  const q = useQuery({ ...lettersQuery(api) });
  const sentQ = useQuery({ ...sentLettersQuery(api), enabled: tab === 'out' });
  const { unlock, del, restore } = useLetterActions();
  return (
    <Authed>
      <Screen title={t('uiLettersTitle')} hint={t('uiLettersHint')} footer={tab === 'in' ? <Button variant="accent" icon="mail" onClick={() => navigate('/')}>{t('uiLetterWrite')}</Button> : undefined}>
        <div role="tablist" className="grid grid-cols-2 gap-1 rounded-full bg-surface p-1">
          {(['in', 'out'] as const).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`press min-h-11 rounded-full text-sm font-semibold ${tab === k ? 'bg-accent text-accent-ink' : 'text-muted'}`}>{t(k === 'in' ? 'uiLetterTabIncoming' : 'uiLetterTabSent')}</button>
          ))}
        </div>
        {tab === 'out' ? (
          <Q q={sentQ} rows={3}>{(d) => (d.letters.length === 0 ? <EmptyState text={t('ltSentEmpty')} /> : (
            <ul className="m-0 flex flex-col gap-3 p-0">
              {d.letters.map((l) => (
                <li key={l.id} className="list-none">
                  <Card tone="surface" className="flex flex-col gap-2">
                    <span className="flex items-center justify-between gap-2"><span className="truncate font-semibold">{l.self ? t('ltSelfName') : l.recipientName ?? t('ltAnon')}</span><time className="shrink-0 text-sm text-muted">{fmtDate(lang, l.createdAt)}</time></span>
                    <span className="text-sm text-muted">{l.status === 'opened' ? t(l.openedByOwner ? 'ltStOwner' : 'ltStOpened') : t('ltStSealed', { date: fmtDate(lang, l.opensAt, { day: 'numeric', month: 'short', year: 'numeric' }) })}</span>
                    <span className="line-clamp-3 break-words">{l.body}</span>
                    {l.canDelete && <Button variant="ghost" disabled={del.isPending} onClick={() => del.mutate(l.id)}>{t('uiDelete')}</Button>}
                  </Card>
                </li>
              ))}
            </ul>
          ))}</Q>
        ) : (
          <Q q={q} rows={3}>{(d) => {
            const letters = d.letters as Letter[];
            return (
              <>
                {deleted !== undefined && (
                  <Card tone="raised" className="flex flex-col gap-2">
                    <p className="m-0">{t('uiLetterDeleted')}</p>
                    <Button variant="ghost" icon="refresh" disabled={restore.isPending} onClick={() => restore.mutate(deleted, { onSuccess: () => navigate('/letters', { replace: true }) })}>{t('uiLetterRestore')}</Button>
                  </Card>
                )}
                {letters.length === 0 ? <EmptyState text={t('uiLettersEmpty')} /> : (
                  <ul className="m-0 flex flex-col gap-3 p-0">
                    {letters.map((l) => {
                      const name = (l.opened ? l.authorName : l.hintLetter) ?? '';
                      return (
                        <li key={l.id} className="list-none">
                          <Card tone={l.opened ? 'surface' : 'raised'} className="flex flex-col gap-2">
                            <div className="flex items-start gap-3">
                              <span aria-hidden className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-surface-2 font-semibold text-ink">
                                {name.trim().charAt(0).toUpperCase() || '?'}
                                {!l.opened && <span className="absolute -end-1 -bottom-1 flex h-5 w-5 items-center justify-center rounded-full bg-accent text-accent-ink"><Icon name="lock" size={12} /></span>}
                              </span>
                              {l.opened && l.body !== undefined ? (
                                <Link to={`/letters/${l.id}`} className="press flex min-w-0 flex-1 flex-col gap-1 text-ink no-underline">
                                  <span className="flex items-center justify-between gap-2"><span className="truncate font-semibold">{l.authorName}</span><time className="shrink-0 text-sm text-muted">{fmtDate(lang, l.createdAt)}</time></span>
                                  <span className="line-clamp-2 break-words text-muted">{l.body}</span>
                                </Link>
                              ) : (
                                <div className="flex min-w-0 flex-1 flex-col gap-1">
                                  <span className="flex items-center justify-between gap-2"><span className="truncate font-semibold">{t('uiLetterLocked', { l: l.hintLetter ?? '?' })}</span><time className="shrink-0 text-sm text-muted">{fmtDate(lang, l.createdAt)}</time></span>
                                  <span className="text-sm text-muted">{t('uiLetterOpensNY')}</span>
                                  {!l.opened && l.hintWords && l.hintWords.length > 0 && <span className="text-sm text-muted">{t('ltHintLine', { hint: l.hintWords.join(' · ') })}</span>}
                                </div>
                              )}
                            </div>
                            {!l.opened && <Button variant="ghost" disabled={unlock.isPending} onClick={() => unlock.mutate(l.id)}>{t('uiLetterUnlock', { n: POINT_COSTS.letter_unlock })}</Button>}
                          </Card>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            );
          }}</Q>
        )}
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
        <p aria-hidden className="m-0 text-end text-sm text-muted">{[...text].length}/500</p>
      </Screen>
    </Authed>
  );
}
