import '../styles/lazy.css';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { unwrap } from '../api/client.ts';
import { api } from '../api/index.ts';
import { useI18n } from '../i18n/index.tsx';
import { Authed, Back } from '../ui/Authed.tsx';
import { Button } from '../ui/Button.tsx';
import { Screen } from '../ui/Screen.tsx';
import { EmptyState, ErrorState, Skeleton } from '../ui/States.tsx';

// Idea 37 "Do'stlarim archalari": the archas I answered, and the named people who answered mine. Anonymous answers never reach this list (the API drops them).
export function FriendsTrees() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ['me', 'friends-trees'], queryFn: () => unwrap(api.GET('/v1/me/friends-trees')) });
  return (
    <Authed>
      <Back to="/profile" />
      <Screen name="friends" title={t('uiFriendsTitle')} hint={t('uiFriendsHint')}>
        {q.isPending ? <Skeleton /> : q.error ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : (
          <div className="flex flex-col gap-5">
            <section aria-labelledby="friends-played">
              <h2 id="friends-played" className="font-heading text-base font-bold">{t('uiFriendsPlayed')}</h2>
              {q.data.played.length === 0 ? <EmptyState name="friends.played-empty" text={t('uiFriendsNone')} /> : (
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                  {q.data.played.map((r) => (
                    <li key={r.treeId}>
                      <Button name="friends.played-row" variant="ghost" className="glass-panel flex w-full flex-col items-start gap-1 p-3 text-start" onClick={() => navigate(`/g/${r.treeId}`)}>
                        <span className="font-bold">{r.title}</span>
                        <span className="text-sm text-muted">{t('uiFriendsScore').replace('{score}', String(r.myScore))}{r.ownerName ? ` · ${r.ownerName}` : ''}</span>
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section aria-labelledby="friends-answered">
              <h2 id="friends-answered" className="font-heading text-base font-bold">{t('uiFriendsAnswered')}</h2>
              {q.data.answeredMe.length === 0 ? <EmptyState name="friends.answered-empty" text={t('uiFriendsNone')} /> : (
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                  {q.data.answeredMe.map((r, i) => (
                    <li key={`${r.name}-${i}`}>
                      <Button name="friends.answered-row" variant="ghost" className="glass-panel flex w-full flex-col items-start gap-1 p-3 text-start" disabled={!r.treeId} onClick={() => r.treeId && navigate(`/g/${r.treeId}`)}>
                        <bdi className="font-bold">{r.name}</bdi>
                        <span className="text-sm text-muted">{t('uiFriendsScore').replace('{score}', String(r.score))}</span>
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </Screen>
    </Authed>
  );
}
