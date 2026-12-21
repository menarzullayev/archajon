import '../styles/lazy.css';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle } from '@phosphor-icons/react';
import { useNavigate } from 'react-router';
import { unwrap } from '../api/client.ts';
import { myTreesQuery } from '../api/hooks.ts';
import { api } from '../api/index.ts';
import { TOPICS, type Topic } from '../flows/draft.ts';
import { asLevel, LEVEL_KEYS } from '../flows/levels.ts';
import { useI18n } from '../i18n/index.tsx';
import { haptic } from '../telegram/index.ts';
import { Authed, Back, Q } from '../ui/Authed.tsx';
import { Button } from '../ui/Button.tsx';
import { Screen } from '../ui/Screen.tsx';
import { useToast } from '../ui/Toast.tsx';
import { TOPIC_KEYS } from './Create.tsx';

const picture = (topic: string) => `${import.meta.env.BASE_URL}emoji/topic-${(TOPICS as readonly string[]).includes(topic) ? topic : 'mixed'}.webp`;

/** "Archalarim" (idea 43): every tree of the person, one per topic. A tap makes it the current one (home, letters and the workshop follow it) and opens it. */
export function MyTrees() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery(myTreesQuery(api));
  const pick = useMutation({
    mutationFn: (treeId: string) => unwrap(api.PUT('/v1/me/current-tree', { body: { treeId } })),
    onSuccess: async () => { haptic.select(); await qc.invalidateQueries(); navigate('/home', { replace: true }); },
    onError: () => toast(t('uiErrorTitle'), 'error'),
  });
  return (
    <Authed>
      <Back to="/home" />
      <Screen name="my-trees" title={t('uiMyTrees')} hint={t('uiMyTreesHint')}>
        <Q q={q} rows={3}>{(d) => (
          <>
            <ul data-name="my-trees.list" className="m-0 flex list-none flex-col gap-3 p-0">
              {d.trees.map((x) => (
                <li key={x.id}>
                  <button type="button" data-name="my-trees.item-button" aria-current={x.current} disabled={pick.isPending} onClick={() => (x.current ? navigate('/home', { replace: true }) : pick.mutate(x.id))} className={`glass-panel press flex w-full items-center gap-3 p-3 text-start ${x.current ? 'rank-me' : ''}`}>
                    {x.topic === 'quick'   // quick mode (idea 1) has no topic picture: its bolt, as on the topic screen
                      ? <span aria-hidden data-name="my-trees.item-quick-icon" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-accent/25 text-2xl leading-none">⚡</span>
                      : <img src={picture(x.topic)} alt="" width={44} height={44} className="shrink-0" />}
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span data-name="my-trees.item-title" className="font-heading text-base leading-snug font-black [overflow-wrap:anywhere]"><bdi>{x.title}</bdi></span>
                      <span data-name="my-trees.item-facts" className="text-sm font-semibold text-muted">{(TOPICS as readonly string[]).includes(x.topic) ? t(TOPIC_KEYS[x.topic as Topic]) : ''} · {t('uiHomeFriendsN', { n: x.guessCount })} · {t(LEVEL_KEYS[asLevel(x.level)])}</span>
                    </span>
                    {x.current && <CheckCircle size={26} weight="fill" aria-hidden className="shrink-0 text-accent-text" />}
                    {x.current && <span className="sr-only">{t('uiMyTreesCurrent')}</span>}
                  </button>
                </li>
              ))}
            </ul>
            {d.trees.length < TOPICS.length && <Button name="my-trees.new-button" variant="accent" icon="sparkles" onClick={() => navigate('/create')}>{t('uiMyTreesNew')}</Button>}
          </>
        )}</Q>
      </Screen>
    </Authed>
  );
}
