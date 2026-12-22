import '../styles/lazy.css';
import { useQuery } from '@tanstack/react-query';
import { unwrap } from '../api/client.ts';
import { api } from '../api/index.ts';
import { useI18n } from '../i18n/index.tsx';
import { Authed, Back } from '../ui/Authed.tsx';
import { Screen } from '../ui/Screen.tsx';
import { EmptyState, ErrorState, Skeleton } from '../ui/States.tsx';

// Idea 20 "Do'stlaringiz nazarida siz": the owner's friends' portrait. Aggregates only (the API keeps the friends anonymous): nothing before
// 5 answers; per question the friends' most common pick next to the owner's own answer; one overall line.
export interface PortraitQuestion { position: number; body: string; options: string[]; ownerOption: number; friendsTopOption: number }
export type PortraitView = { ready: false; answers: number; need: number } | { ready: true; answers: number; overall: 'majority' | 'half' | 'minority'; questions: PortraitQuestion[] };

export function Portrait() {
  const { t } = useI18n();
  const me = useQuery({ queryKey: ['trees', 'me'], queryFn: () => unwrap(api.GET('/v1/trees/me')) });
  const treeId = me.data?.id;
  const portrait = useQuery({
    queryKey: ['trees', treeId, 'portrait'],
    enabled: !!treeId,
    queryFn: async () => unwrap(api.GET('/v1/trees/{id}/portrait', { params: { path: { id: treeId! } } })) as unknown as PortraitView,
  });
  const overallText = (o: 'majority' | 'half' | 'minority') => t(o === 'majority' ? 'uiPortraitMajority' : o === 'half' ? 'uiPortraitHalf' : 'uiPortraitMinority');
  return (
    <Authed>
      <Back to="/home" />
      <Screen name="portrait" title={t('uiPortraitTitle')}>
        {me.isPending || portrait.isPending ? <Skeleton /> : me.error || portrait.error ? <ErrorState error={me.error ?? portrait.error} onRetry={() => { void me.refetch(); void portrait.refetch(); }} /> : !portrait.data ? <EmptyState name="portrait.empty" text={t('uiPortraitTitle')} /> : portrait.data.ready === false ? (
          <p data-name="portrait.need" className="m-0 text-center text-sm font-bold text-muted">
            {t('uiPortraitNeed').replace('{n}', String(portrait.data.need - portrait.data.answers)).replace('{k}', String(portrait.data.answers))}
          </p>
        ) : (
          <div className="flex flex-col gap-4">
            <p data-name="portrait.overall" className="m-0 text-center font-heading text-h4 font-black">{overallText(portrait.data.overall)}</p>
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {portrait.data.questions.map((q) => (
                <li key={q.position} data-name="portrait.question" className="glass-panel flex flex-col gap-1 p-3 text-start">
                  <span className="font-bold">{q.body}</span>
                  <span className="text-sm text-muted">{t('uiPortraitYou').replace('{a}', q.options[q.ownerOption] ?? '')}</span>
                  <span className="text-sm text-muted">{t('uiPortraitFriends').replace('{a}', q.options[q.friendsTopOption] ?? '')}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Screen>
    </Authed>
  );
}
