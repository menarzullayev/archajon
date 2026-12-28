import '../../styles/lazy.css';
import { useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { LockKey } from '@phosphor-icons/react';
import { POINT_COSTS } from '@archajon/shared/prices';
import { Navigate, useNavigate, useParams } from 'react-router';
import { lettersQuery } from '../../api/hooks.ts';
import { api } from '../../api/index.ts';
import { useI18n } from '../../i18n/index.tsx';
import { Authed, Back, Q } from '../../ui/Authed.tsx';
import { Button } from '../../ui/Button.tsx';
import { Screen } from '../../ui/Screen.tsx';
import { Named } from '../../ui/Named.tsx';
import { fmtDate, useLetterActions, type Letter } from './letters.ts';

/** Stitch 40: one letter. Opened: the full text on a glass paper with a gold edge, author and date; delete is soft and can be restored from the box.
 *  Sealed: the wax seal and the unlock action only. Reply, complaint, photo and voice are not in the API yet (see the report). */
export function LetterView() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const id = Number(useParams().id);
  const q = useQuery({ ...lettersQuery(api) });
  const { unlock, del } = useLetterActions();
  const deleting = useRef(false);
  return (
    <Authed>
      <Back to="/letters" />
      <Q q={q} rows={2}>{(d) => {
        const l = (d.letters as Letter[]).find((x) => x.id === id);
        // the list refreshes right after a delete and the letter is gone: leave with the same 'deleted' note, or the restore box would be lost
        if (!l) return <Navigate to="/letters" replace state={deleting.current ? { deleted: id } : null} />;
        if (!l.opened || l.body === undefined) {
          return (
            <Screen name="letter-locked" title={t('uiLetterLocked', { l: l.hintLetter ?? '?' })} hint={t('uiLetterOpensNY')}
              footer={<Button name="letter-locked.unlock-button" variant="accent" disabled={unlock.isPending} onClick={() => unlock.mutate(l.id)}>{t('uiLetterUnlock', { n: POINT_COSTS.letter_unlock })}</Button>}>
              <section data-name="letter-locked.panel" className="glass-panel flex justify-center p-6">
                <span aria-hidden data-name="letter-locked.seal-icon" className="wax-seal h-24 w-24"><LockKey size={44} weight="duotone" /></span>
              </section>
            </Screen>
          );
        }
        return (
          <Screen
            name="letter-view"
            title={t('uiLetterFrom', { name: l.authorName ?? '' })}
            titleNode={<Named text={t('uiLetterFrom', { name: l.authorName ?? '' })} names={[l.authorName]} />}
            hint={fmtDate(lang, l.createdAt, { dateStyle: 'long', timeStyle: 'short' })}
            footer={<Button name="letter-view.delete-button" variant="ghost" className="glass-chip letter-chip" icon="close" disabled={del.isPending} onClick={() => { deleting.current = true; del.mutate(l.id, { onSuccess: () => navigate('/letters', { replace: true, state: { deleted: l.id } }), onError: () => { deleting.current = false; } }); }}>{t('uiDelete')}</Button>}
          >
            <article data-name="letter-view.paper" className="glass-panel letter-paper">
              <p data-name="letter-view.body" className="m-0 text-lg leading-relaxed whitespace-pre-wrap break-words">{l.body}</p>
            </article>
          </Screen>
        );
      }}</Q>
    </Authed>
  );
}
