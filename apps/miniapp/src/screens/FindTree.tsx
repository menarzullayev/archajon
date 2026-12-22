import '../styles/lazy.css';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { unwrap } from '../api/client.ts';
import { ApiFailure } from '../api/errors.ts';
import { api } from '../api/index.ts';
import { useI18n } from '../i18n/index.tsx';
import { isFindNumber, normalizeFindNumber } from '../flows/find.ts';
import { Authed, Back } from '../ui/Authed.tsx';
import { Button } from '../ui/Button.tsx';
import { Field } from '../ui/Option.tsx';
import { Screen } from '../ui/Screen.tsx';

// Idea 13: a tree by its six-digit number. Only a tree whose owner switched the number on is found; a miss and an opted-out tree read the same.
export function FindTree() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [num, setNum] = useState('');
  const ok = isFindNumber(num);
  const find = useMutation({
    mutationFn: (n: string) => unwrap(api.GET('/v1/trees/by-number/{id}', { params: { path: { id: n } } })),
  });
  const err = find.error instanceof ApiFailure ? find.error.status : null;
  const msg = err === 429 ? t('uiFindRateLimited') : err === 404 ? t('uiFindNotFound') : err ? t('uiErrorTitle') : null;
  return (
    <Authed>
      <Back to="/profile" />
      <Screen name="find" title={t('uiFindTitle')} hint={t('uiFindHint')}>
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (ok) find.mutate(num); }}>
          <Field name="find.number-input" id="find-number-input" label={t('uiFindNumberLabel')} inputMode="numeric" autoComplete="off" maxLength={6} value={num} onChange={(e) => setNum(normalizeFindNumber(e.target.value))} />
          <Button name="find.submit" variant="accent" busy={find.isPending} disabled={!ok} onClick={() => find.mutate(num)}>{t('uiFindSubmit')}</Button>
        </form>
        {msg ? <p role="alert" data-name="find.error" className="m-0">{msg}</p> : null}
        {find.data ? (
          <div data-name="find.result" className="glass-panel flex flex-col gap-2 p-4">
            <span className="font-heading text-lg font-bold">{find.data.title}</span>
            <span className="text-sm text-muted">{t('uiFindResultMeta').replace('{n}', String(find.data.guessCount))}{find.data.ownerName ? ` · ${find.data.ownerName}` : ''}</span>
            <Button name="find.open" variant="ghost" onClick={() => navigate(`/g/${find.data!.treeId}`)}>{t('uiFindOpen')}</Button>
          </div>
        ) : null}
      </Screen>
    </Authed>
  );
}
