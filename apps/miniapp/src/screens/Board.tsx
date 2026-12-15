import * as Radio from '@radix-ui/react-radio-group';
import { useState } from 'react';
import { useBoard, type Scope } from '../api/hooks.ts';
import { useBoot } from '../boot.tsx';
import { useI18n } from '../i18n/index.tsx';
import type { Key } from '../i18n/translate.ts';
import { Nav } from '../ui/Nav.tsx';
import { Screen } from '../ui/Screen.tsx';
import { BootError, EmptyState, ErrorState, Skeleton } from '../ui/States.tsx';

const SCOPES: [Scope, Key][] = [['day', 'uiScopeDay'], ['region', 'uiScopeRegion'], ['friends', 'uiScopeFriends']];

export function Board() {
  const { t } = useI18n();
  const { boot, retry } = useBoot();
  const [scope, setScope] = useState<Scope>('day');
  const board = useBoard(scope, boot.status === 'ready');
  if (boot.status === 'error' || boot.status === 'no-telegram') return <BootError boot={boot} retry={retry} />;
  return (
    <>
      <Screen title={t('uiLeaderboard')}>
        <Radio.Root value={scope} onValueChange={(v) => setScope(v as Scope)} aria-label={t('uiLeaderboard')} className="flex gap-2">
          {SCOPES.map(([v, k]) => <Radio.Item key={v} value={v} className="min-h-12 flex-1 rounded-(--radius-base) bg-surface-2 data-[state=checked]:bg-primary data-[state=checked]:text-primary-ink">{t(k)}</Radio.Item>)}
        </Radio.Root>
        {board.isPending ? <Skeleton rows={5} /> : board.error ? <ErrorState error={board.error} onRetry={() => void board.refetch()} /> : board.data!.entries.length === 0 ? <EmptyState text={t('uiBoardEmpty')} /> : (
          <ol className="m-0 flex flex-col gap-2 p-0">
            {board.data!.entries.map((e) => (
              <li key={e.treeId} className={`flex list-none items-center gap-3 rounded-(--radius-base) border p-3 ${e.isMe ? 'border-accent bg-surface-2' : 'border-line bg-surface'}`}>
                <span className="w-8 font-heading text-lg">{e.rank}</span>
                <span className="min-w-0 flex-1 truncate">{e.title} <span className="text-muted">· {e.isMe ? t('uiYou') : e.ownerName}</span></span>
                <span>{t('uiBaubles', { n: e.guessCount })}</span>
              </li>
            ))}
          </ol>
        )}
      </Screen>
      <Nav />
    </>
  );
}
