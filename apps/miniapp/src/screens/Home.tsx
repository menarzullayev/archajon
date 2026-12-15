import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { ApiFailure } from '../api/errors.ts';
import { useMyTree } from '../api/hooks.ts';
import { useBoot } from '../boot.tsx';
import { parseTreeParam } from '../flows/guess.ts';
import { useI18n } from '../i18n/index.tsx';
import { Tree } from '../tree/Tree.tsx';
import { Button } from '../ui/Button.tsx';
import { Nav } from '../ui/Nav.tsx';
import { Screen } from '../ui/Screen.tsx';
import { ShareSheet } from '../ui/ShareSheet.tsx';
import { BootError, EmptyState, ErrorState, Skeleton } from '../ui/States.tsx';
import { TreeMark } from '../ui/TreeMark.tsx';

let deepLinkHandled = false; // a friend's link opens the guess flow once per app start, not on every visit to Home
/** For tests: start a fresh app run. */
export const resetDeepLink = () => { deepLinkHandled = false; };

export function Home() {
  const { t } = useI18n();
  const { boot, retry, launch } = useBoot();
  const navigate = useNavigate();
  const tree = useMyTree(boot.status === 'ready');
  const friendTree = parseTreeParam(launch.startParam);
  useEffect(() => {
    if (boot.status === 'ready' && friendTree && !deepLinkHandled) { deepLinkHandled = true; navigate(`/g/${friendTree}`, { replace: true }); }
  }, [boot.status, friendTree, navigate]);

  if (boot.status === 'pending' || (boot.status === 'ready' && tree.isPending)) return <Skeleton />;
  if (boot.status !== 'ready') return <BootError boot={boot} retry={retry} />;
  if (tree.error instanceof ApiFailure && tree.error.code === 'NOT_FOUND') {
    return (
      <>
        <Screen title={t('uiHomeNoTree')} footer={<Button variant="accent" onClick={() => navigate('/create')}>{t('uiHomeCreate')}</Button>}>
          <TreeMark className="mx-auto h-48" />
          <h2 className="text-xl">{t('uiHowTitle')}</h2>
          <ol className="m-0 flex list-decimal flex-col gap-1 pl-5 text-muted">{(['uiHow1', 'uiHow2', 'uiHow3'] as const).map((k) => <li key={k}>{t(k)}</li>)}</ol>
        </Screen>
        <Nav />
      </>
    );
  }
  if (tree.error) return <ErrorState error={tree.error} onRetry={() => void tree.refetch()} />;
  const data = tree.data!;
  return (
    <>
      <Screen title={data.title || t('uiHomeTree')} hint={t('uiBaubles', { n: data.guessCount })}>
        <Tree ornaments={data.ornaments} />
        <ShareSheet treeId={data.id} ownerName={data.ownerName} />
        <h2 className="text-xl">{t('uiFriendsGuessed')}</h2>
        {data.ornaments.length === 0 ? <EmptyState text={t('uiNoGuesses')} /> : (
          <ul className="m-0 flex flex-wrap gap-2 p-0">{[...data.ornaments].sort((a, b) => b.score - a.score).map((o) => <li key={o.slot} className="list-none rounded-full bg-surface-2 px-3 py-1 text-sm">{o.displayName} · {o.score}</li>)}</ul>
        )}
      </Screen>
      <Nav />
    </>
  );
}
