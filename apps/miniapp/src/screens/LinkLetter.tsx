import '../styles/lazy.css';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { EnvelopeSimpleOpen } from '@phosphor-icons/react';
import { linkLetterProblem, LINK_LETTER } from '@archajon/shared';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { unwrap } from '../api/client.ts';
import { ApiFailure } from '../api/errors.ts';
import { api } from '../api/index.ts';
import { BOT_USERNAME } from '../config.ts';
import { openTelegramUrl } from '../flows/bot.ts';
import { useI18n } from '../i18n/index.tsx';
import { formatDate } from '../i18n/format.ts';
import type { Key } from '../i18n/translate.ts';
import { haptic } from '../telegram/index.ts';
import { Authed, Back } from '../ui/Authed.tsx';
import { Button } from '../ui/Button.tsx';
import { Screen } from '../ui/Screen.tsx';
import { useToast } from '../ui/Toast.tsx';

/** decision 97: the same text rules as the bot, checked here first (the API decides). */
const PROBLEM_KEY: Record<'TOO_SHORT' | 'TOO_LONG' | 'HAS_LINK', Key> = { TOO_SHORT: 'lkTooShort', TOO_LONG: 'lkTooLong', HAS_LINK: 'lkHasLink' };
/** the bot's own start link of a letter (`mk_<code>`): the first person who opens it takes the letter */
export const linkLetterUrl = (code: string): string => `https://t.me/${BOT_USERNAME}?start=mk_${code}`;
const shareUrl = (link: string, text: string) => `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`;

type Created = { id: number; code: string; expiresAt: string; remaining: number | null; duplicate: boolean };

/** Write a letter by link: text (10-500 characters, no links), the name or anonymous, then the ready screen with the link and the share button. */
export function LinkLetterWrite() {
  const { t, lang } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);
  const trimmed = text.trim();
  const problem = trimmed.length > 0 ? linkLetterProblem(trimmed) : null;
  const inFlight = useRef(false);   // a double press is one request, even before the button is off
  const send = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/link-letters', { body: { body: trimmed, anonymous } })) as Promise<Created>,
    onSettled: () => { inFlight.current = false; },
    onSuccess: async (r) => { haptic.notify('success'); setCreated(r); await qc.invalidateQueries({ queryKey: ['link-letters'] }); },
    onError: (e) => {
      const code = e instanceof ApiFailure ? e.code : '';
      const key: Key = code === 'LINK_PENDING_LIMIT' ? 'errLinkPending' : code === 'LETTER_LIMIT_DAY' ? 'errLetterLimitDay' : code === 'TEXT_BLOCKED' ? 'errLetterBlocked' : 'uiErrorTitle';
      toast(t(key), 'error');
    },
  });
  if (created) {
    const link = linkLetterUrl(created.code);
    return (
      <Authed>
        <Back />
        <Screen name="letters.link-ready" title={t('uiLkReadyTitle')} hint={t('uiLkReadyHint')}>
          <section data-name="letters.link-card" className="glass-panel page-in flex flex-col gap-3 p-4">
            <p data-name="letters.link-url" className="m-0 break-all text-sm font-semibold tabular-nums">{link}</p>
            <p data-name="letters.link-expiry" className="m-0 text-sm text-muted">{t('uiLkExpiry', { date: formatDate(created.expiresAt, lang) })}</p>
            <p data-name="letters.link-warn" className="m-0 text-sm font-semibold">{t('uiLkWarn')}</p>
            <Button name="letters.link-share-button" variant="accent" onClick={() => openTelegramUrl(shareUrl(link, t('lkShareText')))}>{t('btnLkShare')}</Button>
            <Button name="letters.link-mine-button" variant="ghost" className="glass-chip" onClick={() => navigate('/letters/link')}>{t('btnLkMineList')}</Button>
          </section>
        </Screen>
      </Authed>
    );
  }
  return (
    <Authed>
      <Back />
      <Screen name="letters.link-write" title={t('uiLkWriteTitle')} hint={t('uiLkWriteHint')}>
        <section data-name="letters.link-form" className="glass-panel page-in flex flex-col gap-4 p-4">
          <EnvelopeSimpleOpen aria-hidden size={36} weight="duotone" className="self-center text-accent-text" />
          <label htmlFor="link-letter-text" className="sr-only">{t('uiLkWriteTitle')}</label>
          <textarea id="link-letter-text" data-name="letters.link-text" value={text} rows={6} maxLength={LINK_LETTER.maxChars + 50}
            placeholder={t('uiLkPlaceholder')} onChange={(e) => setText(e.target.value)} className="w-full resize-none rounded-(--radius-base) border border-primary bg-surface p-4 text-lg outline-none focus-visible:border-accent" />
          <p data-name="letters.link-counter" className="m-0 text-end text-sm text-muted tabular-nums">{t('uiLkCounter', { n: [...trimmed].length })}</p>
          {problem && <p role="alert" data-name="letters.link-problem" className="m-0 text-sm font-semibold text-danger">{t(PROBLEM_KEY[problem])}</p>}
          <fieldset data-name="letters.link-name" className="m-0 flex flex-col gap-2 border-0 p-0">
            <label className="flex items-center gap-3"><input type="radio" name="link-name" data-name="letters.link-name-show" checked={!anonymous} onChange={() => setAnonymous(false)} /> {t('uiLkNameShow')}</label>
            <label className="flex items-center gap-3"><input type="radio" name="link-name" data-name="letters.link-name-anon" checked={anonymous} onChange={() => setAnonymous(true)} /> {t('uiLkNameAnon')}</label>
          </fieldset>
          <p data-name="letters.link-warn" className="m-0 text-sm font-semibold">{t('uiLkWarn')}</p>
          <Button name="letters.link-submit-button" variant="accent" disabled={send.isPending || problem !== null || trimmed.length === 0} onClick={() => { if (inFlight.current) return; inFlight.current = true; send.mutate(); }}>{t('uiLkSubmit')}</Button>
        </section>
      </Screen>
    </Authed>
  );
}

type LinkRow = { id: number; code?: string; body?: string; anonymous: boolean; opened: boolean; authorName?: string | null; hintLetter?: string | null; status?: 'waiting' | 'sealed' | 'opened' | 'expired'; expiresAt?: string };
/** The person's own letters by link: sent (with the link while nobody has taken it yet) and received (the text once it is open). */
export function LinkLetterMine() {
  const { t, lang } = useI18n();
  /** the three states a sent letter shows: nobody has opened it yet, it was accepted (taken, sealed or opened), or its time ran out */
  const stateText = (s?: string) => (s === 'waiting' ? t('uiLkWaiting') : s === 'expired' ? t('uiLkStateExpired') : t('uiLkStateTaken'));
  const q = useQuery({ queryKey: ['link-letters'], queryFn: () => unwrap(api.GET('/v1/link-letters')) });
  const sent = (q.data?.sent ?? []) as unknown as Array<LinkRow & { code: string; body: string }>;
  const received = (q.data?.received ?? []) as unknown as LinkRow[];
  return (
    <Authed>
      <Back />
      <Screen name="letters.link-mine" title={t('uiLkMineTitle')}>
        {q.isPending ? null : sent.length === 0 && received.length === 0 ? (
          <p data-name="letters.link-empty" className="m-0 text-center text-sm text-muted">{t('uiLkEmpty')}</p>
        ) : (<>
          {sent.length > 0 && (
            <section data-name="letters.link-sent" className="flex flex-col gap-2">
              <h2 className="text-h4">{t('uiLkSentHead')}</h2>
              {sent.map((l) => (
                <article key={l.id} data-name="letters.link-sent-item" className="glass-chip flex flex-col gap-1 rounded-(--radius-base) p-3">
                  <p className="m-0 line-clamp-2 text-sm">{l.body}</p>
                  <span data-name="letters.link-sent-state" className="text-sm font-semibold">{stateText(l.status)}</span>
                  {l.expiresAt && <span data-name="letters.link-sent-expiry" className="text-sm text-muted">{t('uiLkRowExpiry', { date: formatDate(l.expiresAt, lang) })}</span>}
                  {l.status === 'waiting' && <Button name="letters.link-copy-button" variant="ghost" className="glass-chip !min-h-12 !text-sm" onClick={() => openTelegramUrl(shareUrl(linkLetterUrl(l.code), t('lkShareText')))}>{t('btnLkShare')}</Button>}
                </article>
              ))}
            </section>
          )}
          {received.length > 0 && (
            <section data-name="letters.link-received" className="flex flex-col gap-2">
              <h2 className="text-h4">{t('uiLkRecvHead')}</h2>
              {received.map((l) => (
                <article key={l.id} data-name="letters.link-received-item" className="glass-chip flex flex-col gap-1 rounded-(--radius-base) p-3">
                  {l.opened && l.body ? <p className="m-0 text-sm">{l.body}</p> : <span className="text-sm text-muted">{t('uiLkWaiting')}</span>}
                </article>
              ))}
            </section>
          )}
        </>)}
      </Screen>
    </Authed>
  );
}
