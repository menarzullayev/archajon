import '../styles/lazy.css';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { anonUi, type Lang } from '@archajon/shared';
import { useState } from 'react';
import { useParams } from 'react-router';
import { unwrap } from '../api/client.ts';
import { api } from '../api/index.ts';
import { useI18n } from '../i18n/index.tsx';
import { haptic } from '../telegram/index.ts';
import { Authed, Back } from '../ui/Authed.tsx';
import { Button } from '../ui/Button.tsx';
import { Screen } from '../ui/Screen.tsx';
import { useToast } from '../ui/Toast.tsx';

type Secret = {
  id: string; body: string; createdAt: string; closed: boolean; guessCount: number; isMine: boolean;
  mine: { guessedUserId: number; correct: boolean } | null; revealed: { id: number; name: string } | null;
};

/** Kim bu? (B2): the group's anonymous secrets. Write one, guess who wrote another; after 24 hours the author is shown. */
export function GroupSecrets() {
  const { chatId = '' } = useParams();
  const { lang } = useI18n();
  const ui = anonUi(lang as Lang);
  const toast = useToast();
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const [guessing, setGuessing] = useState<string | null>(null);
  const secrets = useQuery({
    queryKey: ['secrets', chatId],
    queryFn: () => unwrap(api.GET('/v1/groups/{chatId}/secrets', { params: { path: { chatId: Number(chatId) } } })),
  });
  const members = useQuery({
    queryKey: ['group-members', chatId],
    queryFn: () => unwrap(api.GET('/v1/groups/{chatId}/members', { params: { path: { chatId: Number(chatId) } } })),
    enabled: guessing !== null,
  });
  const post = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/groups/{chatId}/secrets', { params: { path: { chatId: Number(chatId) } }, body: { body: text.trim() } })),
    onSuccess: () => { haptic.notify('success'); setText(''); void qc.invalidateQueries({ queryKey: ['secrets', chatId] }); },
    onError: () => toast(ui.blocked),
  });
  const guess = useMutation({
    mutationFn: (v: { secretId: string; guessedUserId: number }) =>
      unwrap(api.POST('/v1/groups/{chatId}/secrets/{id}/guess', { params: { path: { chatId: Number(chatId), id: v.secretId } }, body: { guessedUserId: v.guessedUserId } })),
    onSuccess: (r) => {
      setGuessing(null);
      haptic.notify(r.correct ? 'success' : 'warning');
      toast(r.correct ? ui.correct : ui.wrong);
      void qc.invalidateQueries({ queryKey: ['secrets', chatId] });
    },
    onError: () => toast(ui.closed),
  });
  const rows = (secrets.data?.secrets ?? []) as Secret[];
  return (
    <Authed>
      <Back to="/" />
      <Screen name="secrets.screen" title={ui.title} hint={ui.intro}>
        <div className="flex flex-col gap-2" data-name="secrets.compose">
          <textarea className="w-full rounded-(--radius-base) bg-surface-2 p-3" maxLength={300} rows={3} placeholder={ui.placeholder} value={text}
            data-name="secrets.text" onChange={(e) => setText(e.target.value)} />
          <Button name="secrets.post-button" variant="accent" disabled={text.trim().length < 3 || post.isPending} onClick={() => post.mutate()}>{ui.post}</Button>
        </div>
        <ul className="mt-4 flex flex-col gap-3" data-name="secrets.list">
          {rows.map((s) => (
            <li key={s.id} className="rounded-(--radius-base) bg-surface-2 p-3" data-name="secrets.card">
              <p>{s.body}</p>
              <p className="mt-2 text-sm">{ui.guesses.replace('{n}', String(s.guessCount))}</p>
              {s.isMine && <p className="text-sm">{ui.yours}</p>}
              {s.mine && <p className="text-sm">{s.mine.correct ? ui.correct : ui.wrong}</p>}
              {s.closed && s.revealed && <p className="text-sm font-semibold">{ui.revealed.replace('{name}', s.revealed.name)}</p>}
              {s.closed && !s.revealed && <p className="text-sm">{ui.closed}</p>}
              {!s.isMine && !s.mine && !s.closed && (
                guessing === s.id ? (
                  <div className="mt-2 flex flex-col gap-2" data-name="secrets.pick">
                    <p className="text-sm">{ui.pickMember}</p>
                    {(members.data?.members ?? []).map((m) => (
                      <Button key={m.id} name="secrets.pick-member" variant="ghost" className="glass-chip"
                        disabled={guess.isPending} onClick={() => guess.mutate({ secretId: s.id, guessedUserId: m.id })}>{m.name}</Button>
                    ))}
                  </div>
                ) : (
                  <Button name="secrets.guess-button" variant="ghost" className="glass-chip mt-2" onClick={() => setGuessing(s.id)}>{ui.guess}</Button>
                )
              )}
            </li>
          ))}
        </ul>
      </Screen>
    </Authed>
  );
}
