import '../styles/lazy.css';
import { useMutation, useQuery } from '@tanstack/react-query';
import { EnvelopeSimpleOpen, LockKey } from '@phosphor-icons/react';
import { POINT_COSTS } from '@archajon/shared/prices';
import { useState, type CSSProperties } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { unwrap } from '../api/client.ts';
import { ApiFailure } from '../api/errors.ts';
import { lettersQuery, sentLettersQuery } from '../api/hooks.ts';
import { api } from '../api/index.ts';
import { useI18n } from '../i18n/index.tsx';
import { haptic } from '../telegram/index.ts';
import { Authed, Back, Q } from '../ui/Authed.tsx';
import { BaubleAvatar } from '../ui/art.tsx';
import { Button } from '../ui/Button.tsx';
import { Screen } from '../ui/Screen.tsx';
import { ErrorState, InlineError } from '../ui/States.tsx';
import { useToast } from '../ui/Toast.tsx';
import { fmtDate, useLetterActions, type Letter } from './letters/letters.ts';

// Decision 36 (Tungi sehr): the box is a night page of glass rows with a gold envelope, the wax seal marks the sealed letters.
const ROW = 'glass-panel flex flex-col gap-2';
/** Each row comes in a little after the one above (capped, so a long box does not wait). */
const rowIn = (i: number): CSSProperties => ({ animationDelay: `${Math.min(i, 6) * 60}ms` });

/** The box's header on the night sky: a gold envelope in a soft glow, the page hint and, with letters, the count ("3 ta maktub, 1 tasi ochilgan"). */
function BoxHero({ hint, count }: { hint: string; count?: string | undefined }) {
  return (
    <section data-name="letters.hero" className="flex flex-col items-center gap-2 text-center">
      <span aria-hidden data-name="letters.hero-icon" className="letter-hero-disc flex h-20 w-20 items-center justify-center rounded-full text-accent-text">
        <EnvelopeSimpleOpen size={44} weight="duotone" />
      </span>
      <p data-name="letters.hero-hint" className="m-0 max-w-[32ch] text-sm font-semibold text-muted">{hint}</p>
      {count && <p data-name="letters.hero-count" className="m-0 font-heading text-base font-black">{count}</p>}
    </section>
  );
}

/** An empty box or list: a glass card with the envelope and the existing line (the call to action is the footer's gold button). */
function BoxEmpty({ text }: { text: string }) {
  return (
    <div data-name="letters.empty-card" className="glass-panel flex flex-col items-center gap-3 p-5 text-center">
      <EnvelopeSimpleOpen data-name="letters.empty-icon" size={52} weight="duotone" aria-hidden className="text-accent-text" />
      <p data-name="letters.empty-text" className="m-0 text-muted">{text}</p>
    </div>
  );
}

/** A received letter. Opened: the sender and a two-line preview (a link to the whole text). Sealed: the wax seal on the avatar, the opening line and the early-opening chip. */
function Incoming({ l, index, pending, onUnlock }: { l: Letter; index: number; pending: boolean; onUnlock: (id: number) => void }) {
  const { t, lang } = useI18n();
  const name = (l.opened ? l.authorName : l.hintLetter) ?? '';
  return (
    <div data-name="letters.item" className={`${ROW} p-3`}>
      <div className="flex items-start gap-3">
        <span aria-hidden className="relative shrink-0">
          <BaubleAvatar regName="letters.item-avatar" name={name} size={44} slot={index} />
          {!l.opened && <span data-name="letters.item-seal-icon" className="wax-seal absolute -end-1 -bottom-1 h-6 w-6"><LockKey size={13} weight="duotone" /></span>}
        </span>
        {l.opened && l.body !== undefined ? (
          <Link to={`/letters/${l.id}`} data-name="letters.item-link" className="press flex min-w-0 flex-1 flex-col gap-1 text-ink no-underline">
            <span className="flex items-center justify-between gap-2"><span data-name="letters.item-author" className="truncate font-heading font-bold">{l.authorName}</span><time data-name="letters.item-date" className="shrink-0 text-sm text-muted">{fmtDate(lang, l.createdAt)}</time></span>
            <span data-name="letters.item-body" className="line-clamp-2 break-words text-ink/85">{l.body}</span>
          </Link>
        ) : (
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="flex items-center justify-between gap-2"><span data-name="letters.item-locked-title" className="truncate font-heading font-bold">{t('uiLetterLocked', { l: l.hintLetter ?? '?' })}</span><time data-name="letters.item-locked-date" className="shrink-0 text-sm text-muted">{fmtDate(lang, l.createdAt)}</time></span>
            <span data-name="letters.item-opens-ny" className="inline-flex items-center gap-1.5 text-sm font-bold text-accent-text"><LockKey size={16} weight="duotone" aria-hidden />{t('uiLetterOpensNY')}</span>
            {!l.opened && l.hintWords && l.hintWords.length > 0 && <span data-name="letters.item-hint" className="text-sm text-muted">{t('ltHintLine', { hint: l.hintWords.join(' · ') })}</span>}
          </div>
        )}
      </div>
      {!l.opened && <Button name="letters.unlock-button" variant="ghost" className="glass-chip letter-chip" disabled={pending} onClick={() => onUnlock(l.id)}>{t('uiLetterUnlock', { n: POINT_COSTS.letter_unlock })}</Button>}
    </div>
  );
}

/** decision 84: a person without a tree has no box of their own: say so kindly and offer the two ways to write (the Mini App's tree, the link letter in the bot). */
function NoTree() {
  const { t } = useI18n();
  const navigate = useNavigate();
  return (
    <div data-name="letters.no-tree" className="glass-panel flex flex-col items-center gap-3 p-5 text-center">
      <p data-name="letters.no-tree-text" className="m-0 text-muted">{t('uiLettersNoTree')}</p>
      <Button name="letters.no-tree-create-button" variant="accent" onClick={() => navigate('/create')}>{t('btnMakeTree')}</Button>
      <Button name="letters.no-tree-link-button" variant="ghost" className="glass-chip" onClick={() => navigate('/letters/link/new')}>{t('uiLetterLinkWrite')}</Button>
      <p data-name="letters.no-tree-link-hint" className="m-0 text-center text-sm text-muted">{t('uiLetterLinkHint')}</p>
      <Button name="letters.link-mine-entry" variant="ghost" className="glass-chip" onClick={() => navigate('/letters/link')}>{t('btnLkMineList')}</Button>
    </div>
  );
}

/** Stitch 39: the incoming box (Kelgan) and the sent tab. Sealed letters open on New Year, or now for points (POST /v1/letters/{id}/unlock). */
export function Letters() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const deleted = (useLocation().state as { deleted?: number } | null)?.deleted;
  const [tab, setTab] = useState<'in' | 'out'>('in');
  const q = useQuery({ ...lettersQuery(api) });
  const sentQ = useQuery({ ...sentLettersQuery(api), enabled: tab === 'out' });
  const { unlock, del, restore } = useLetterActions();
  const inbox = q.data?.letters as Letter[] | undefined;
  // the API answers NOT_FOUND for a person with no tree (the same signal Home uses): not an error, the no-tree state
  const noTree = [q.error, sentQ.error].some((e) => e instanceof ApiFailure && e.code === 'NOT_FOUND');
  const count = tab === 'in' && inbox && inbox.length > 0 ? t('ltStateOpened', { n: inbox.length, o: inbox.filter((x) => x.opened).length }) : undefined;
  return (
    <Authed>
      <Screen name="letters" title={t('uiLettersTitle')} footer={tab === 'in' && !noTree ? <Button name="letters.write-button" variant="accent" icon="mail" onClick={() => navigate('/')}>{t('uiLetterWrite')}</Button> : undefined}>
        {!noTree && <BoxHero hint={t('uiLettersHint')} count={count} />}
        {noTree ? <NoTree /> : (<>
        <Button name="letters.link-mine-entry" variant="ghost" className="glass-chip" onClick={() => navigate('/letters/link')}>{t('btnLkMineList')}</Button>
        <div role="tablist" data-name="letters.tabs" className="glass-chip grid grid-cols-2 gap-1 rounded-full p-1">
          {(['in', 'out'] as const).map((k) => (
            <button key={k} type="button" role="tab" data-name={`letters.tab-${k}`} aria-selected={tab === k} onClick={() => setTab(k)} className={`press min-h-11 rounded-full font-heading text-sm font-bold ${tab === k ? 'bg-accent text-accent-ink' : 'text-muted'}`}>{t(k === 'in' ? 'uiLetterTabIncoming' : 'uiLetterTabSent')}</button>
          ))}
        </div>
        {tab === 'out' ? (
          <Q q={sentQ} rows={3} failText={t('uiLettersLoadError')}>{(d) => (d.letters.length === 0 ? <BoxEmpty text={t('ltSentEmpty')} /> : (
            <ul data-name="letters.sent-list" className="m-0 flex flex-col gap-3 p-0">
              {d.letters.map((l, i) => (
                <li key={l.id} className="page-in list-none" style={rowIn(i)}>
                  <div data-name="letters.sent-item" className={`${ROW} p-3`}>
                    <span className="flex items-center justify-between gap-2"><span data-name="letters.sent-name" className="truncate font-heading font-bold">{l.self ? t('ltSelfName') : l.recipientName ?? t('ltAnon')}</span><time data-name="letters.sent-date" className="shrink-0 text-sm text-muted">{fmtDate(lang, l.createdAt)}</time></span>
                    <span data-name="letters.sent-status" className={`text-sm ${l.status === 'opened' ? 'text-muted' : 'font-semibold text-accent-text'}`}>{l.status === 'opened' ? t(l.openedByOwner ? 'ltStOwner' : 'ltStOpened') : t('ltStSealed', { date: fmtDate(lang, l.opensAt, { day: 'numeric', month: 'short', year: 'numeric' }) })}</span>
                    <span data-name="letters.sent-body" className="line-clamp-3 break-words text-ink/85">{l.body}</span>
                    {l.canDelete && <Button name="letters.sent-delete-button" variant="ghost" className="glass-chip letter-chip !w-auto self-start" disabled={del.isPending} onClick={() => del.mutate(l.id)}>{t('uiDelete')}</Button>}
                  </div>
                </li>
              ))}
            </ul>
          ))}</Q>
        ) : (
          <Q q={q} rows={3} failText={t('uiLettersLoadError')}>{(d) => {
            const letters = d.letters as Letter[];
            return (
              <>
                {deleted !== undefined && (
                  <div data-name="letters.deleted-note" className={`${ROW} p-4`}>
                    <p data-name="letters.deleted-text" className="m-0">{t('uiLetterDeleted')}</p>
                    <Button name="letters.restore-button" variant="ghost" icon="refresh" className="glass-chip letter-chip" disabled={restore.isPending} onClick={() => restore.mutate(deleted, { onSuccess: () => navigate('/letters', { replace: true }) })}>{t('uiLetterRestore')}</Button>
                  </div>
                )}
                {letters.length === 0 ? <BoxEmpty text={t('uiLettersEmpty')} /> : (
                  <ul data-name="letters.inbox-list" className="m-0 flex flex-col gap-3 p-0">
                    {letters.map((l, i) => (
                      <li key={l.id} className="page-in list-none" style={rowIn(i)}>
                        <Incoming l={l} index={i} pending={unlock.isPending} onUnlock={(id) => unlock.mutate(id)} />
                      </li>
                    ))}
                  </ul>
                )}
              </>
            );
          }}</Q>
        )}
        </>)}
      </Screen>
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
      <Screen name="write-letter" title={t('uiWriteWish')} hint={t('uiWishHint')} footer={<Button name="write-letter.send-button" variant="accent" icon="mail" disabled={!ok || send.isPending} onClick={() => send.mutate()}>{t('uiSend')}</Button>}>
        <section data-name="write-letter.panel" className="glass-panel flex flex-col gap-3 p-4">
          <label htmlFor="wish" data-name="write-letter.label" className="font-heading font-bold">{t('uiWishLabel')}</label>
          <textarea id="wish" data-name="write-letter.input" value={text} maxLength={500} rows={6} onChange={(e) => setText(e.target.value)} className="w-full resize-none rounded-(--radius-base) border border-primary bg-surface p-4 text-lg leading-relaxed outline-none focus-visible:border-accent" />
          <div className="flex items-center justify-between gap-3">
            <span data-name="write-letter.opens-ny" className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-accent/15 px-3 text-sm font-bold text-accent-text"><LockKey size={16} weight="duotone" aria-hidden />{t('uiLetterOpensNY')}</span>
            <p aria-hidden data-name="write-letter.counter" className="m-0 font-heading text-sm font-black text-muted tabular-nums">{[...text].length}/500</p>
          </div>
        </section>
      </Screen>
    </Authed>
  );
}
