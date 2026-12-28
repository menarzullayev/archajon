import '../styles/lazy.css';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { unwrap } from '../api/client.ts';
import { api } from '../api/index.ts';
import { useMyTree } from '../api/hooks.ts';
import { useI18n } from '../i18n/index.tsx';
import { Authed, Back } from '../ui/Authed.tsx';
import { Button } from '../ui/Button.tsx';
import { Screen } from '../ui/Screen.tsx';

// Idea 49: the rounds of the tree. History (newest first, each with its answers), switching the current round (the links answer it).
// Starting a new round needs its questions (a question picker is not in this screen yet); the API accepts them.
export function Rounds() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const tree = useMyTree(true);
  const id = tree.data?.id ?? '';
  const rounds = useQuery({
    queryKey: ['trees', id, 'rounds'] as const,
    queryFn: () => unwrap(api.GET('/v1/trees/{id}/rounds', { params: { path: { id } } })),
    enabled: id !== '',
  });
  const sw = useMutation({
    mutationFn: (round: number) => unwrap(api.PUT('/v1/trees/{id}/round', { params: { path: { id } }, body: { round } })),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['trees'] }); },
  });
  const list = rounds.data?.rounds ?? [];
  return (
    <Authed>
      <Back to="/tree/settings" />
      <Screen name="rounds" title={t('uiRoundsTitle')} hint={t('uiRoundsHint')}>
        {tree.data ? (
          <div className="flex flex-col gap-2">
            {(list.find((r) => r.current)?.guessCount ?? 0) >= 3 ? (
              <Button name="rounds.new-round" variant="accent" onClick={() => navigate(`/create?round=${rounds.data!.origin}&topic=${tree.data!.topic}`)}>{t('uiRoundNew')}</Button>
            ) : (
              <p data-name="rounds.locked" className="m-0 text-sm text-muted">{t('uiRoundLocked', { n: list.find((r) => r.current)?.guessCount ?? 0 })}</p>
            )}
          </div>
        ) : null}
        <ul data-name="rounds.list" className="m-0 flex list-none flex-col gap-2 p-0">
          {list.map((r) => (
            <li key={r.treeId} data-name={`rounds.round-${r.round}`} className="glass-panel flex items-center justify-between gap-2 p-3">
              <span className="text-sm font-semibold">{t('uiRoundNo', { n: r.round })}{r.current ? ` · ${t('uiRoundCurrent')}` : ''}</span>
              <span className="text-sm text-muted">{t('uiRoundGuesses', { n: r.guessCount })}</span>
              {r.current ? null : (
                <Button name={`rounds.switch-${r.round}`} variant="ghost" busy={sw.isPending} onClick={() => sw.mutate(r.round)}>{t('uiRoundSwitch')}</Button>
              )}
            </li>
          ))}
        </ul>
        {rounds.error ? <p role="alert" data-name="rounds.error" className="m-0">{t('uiErrorTitle')}</p> : null}
      </Screen>
    </Authed>
  );
}
