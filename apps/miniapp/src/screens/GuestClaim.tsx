import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { unwrap } from '../api/client.ts';
import { ApiFailure } from '../api/errors.ts';
import { api } from '../api/index.ts';
import { parseGuestParam } from '../flows/guest.ts';
import { useI18n } from '../i18n/index.tsx';
import { Authed, Back } from '../ui/Authed.tsx';
import { Button } from '../ui/Button.tsx';
import { Screen } from '../ui/Screen.tsx';

// Idea 31, the last step of browser play: the person has connected (terms, privacy and age passed in the normal flow) and now saves the
// guest's answers on the tree. The guest sent no name; this person chooses theirs or hides it. Nothing is saved before this button.
export function GuestClaim() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { token = '' } = useParams();
  const valid = parseGuestParam(`p_${token}`) !== null;
  const [name, setName] = useState('');
  const [hide, setHide] = useState(false);
  const [done, setDone] = useState<{ treeId: string; score: number; total: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const claim = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/me/guest-claim', { body: hide ? { token, hideName: true } : { token, displayName: name.trim() } })),
    onSuccess: (r) => { setErr(null); setDone({ treeId: r.treeId, score: r.score, total: r.total }); void qc.invalidateQueries(); },
    onError: (e) => {
      const code = e instanceof ApiFailure ? e.code : '';
      setErr(code === 'GUEST_TOKEN_USED' ? t('guestUsed') : code === 'GUEST_TOKEN_INVALID' ? t('guestInvalid') : code === 'TREE_CLOSED' ? t('guestClosed')
        : code === 'OWN_TREE' ? t('guestOwn') : code === 'ALREADY_GUESSED' ? t('guestAlready') : t('guestError'));
    },
  });

  const canSave = valid && (hide || name.trim().length > 0) && !claim.isPending;
  return (
    <Authed>
      <Back to="/home" />
      <Screen name="guest.claim" title={t('guestTitle')} hint={t('guestIntro')}>
        {!valid ? <p role="alert">{t('guestInvalid')}</p> : done ? (
          <div className="flex flex-col gap-3">
            <p role="status">{t('guestDone').replace('{score}', String(done.score)).replace('{total}', String(done.total))}</p>
            <Button name="guest.open-tree" variant="accent" onClick={() => navigate(`/g/${done.treeId}`)}>{t('btnGuestSave')}</Button>
          </div>
        ) : (
          <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (canSave) claim.mutate(); }}>
            <label className="flex flex-col gap-1">
              <span>{t('guestNameLabel')}</span>
              <input data-name="guest.name" className="glass-chip p-2" maxLength={32} value={name} disabled={hide} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="flex items-center gap-2">
              <input data-name="guest.hide" type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} />
              <span>{t('guestHide')}</span>
            </label>
            {err ? <p role="alert">{err}</p> : null}
            <Button name="guest.save" variant="accent" busy={claim.isPending} disabled={!canSave} onClick={() => claim.mutate()}>{t('guestSave')}</Button>
          </form>
        )}
      </Screen>
    </Authed>
  );
}
