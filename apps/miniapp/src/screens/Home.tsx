import { ApiFailure, errorKey } from '../api/errors.ts';
import { useMyTree } from '../api/hooks.ts';
import { useBoot } from '../boot.tsx';
import { useI18n } from '../i18n/index.tsx';
import type { Key } from '../i18n/translate.ts';
import { Tree } from '../tree/Tree.tsx';
import { Button } from '../ui/Button.tsx';
import { Screen } from '../ui/Screen.tsx';
import { TreeMark } from '../ui/TreeMark.tsx';

export function Home() {
  const { t } = useI18n();
  const { boot, retry } = useBoot();
  const tree = useMyTree(boot.status === 'ready');
  const failure = (key: Key, again: () => void) => (
    <Screen title={t('uiErrorTitle')} hint={t(key)} footer={<Button onClick={again}>{t('uiRetry')}</Button>} />
  );

  if (boot.status === 'pending' || tree.isPending && boot.status === 'ready') return <p role="status" className="pt-24 text-center text-muted">{t('uiLoading')}</p>;
  if (boot.status === 'no-telegram') return failure('uiAuthFailed', retry);
  if (boot.status === 'error') return failure(errorKey(boot.code), retry);
  if (tree.error instanceof ApiFailure && tree.error.code === 'NOT_FOUND') {
    return (
      <Screen title={t('uiHomeNoTree')} footer={<Button variant="accent" onClick={() => { /* tree creation flow = screens 13-17, after the Stitch screens */ }}>{t('uiHomeCreate')}</Button>}>
        <TreeMark className="mx-auto h-48" />
        <h2 className="text-xl">{t('uiHowTitle')}</h2>
        <ol className="m-0 flex list-decimal flex-col gap-1 pl-5 text-muted">{(['uiHow1', 'uiHow2', 'uiHow3'] as const).map((k) => <li key={k}>{t(k)}</li>)}</ol>
      </Screen>
    );
  }
  if (tree.error) return failure(errorKey(tree.error instanceof ApiFailure ? tree.error.code : 'INTERNAL'), () => void tree.refetch());
  const data = tree.data!;
  return (
    <Screen title={data.title || t('uiHomeTree')} hint={t('uiBaubles', { n: data.guessCount })}>
      <Tree ornaments={data.ornaments} />
      <ul className="m-0 flex flex-wrap gap-2 p-0">{data.ornaments.map((o) => <li key={o.slot} className="list-none rounded-full bg-surface-2 px-3 py-1 text-sm">{o.displayName} · {o.score}</li>)}</ul>
    </Screen>
  );
}
