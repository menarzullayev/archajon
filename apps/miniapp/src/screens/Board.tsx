import * as Radio from '@radix-ui/react-radio-group';
import { useState } from 'react';
import { useBoard, type Scope } from '../api/hooks.ts';
import { useNavigate } from 'react-router';
import { useMe } from '../api/hooks.ts';
import { useBoot } from '../boot.tsx';
import { useI18n } from '../i18n/index.tsx';
import type { Key } from '../i18n/translate.ts';
import { BaubleAvatar } from '../ui/art.tsx';
import { Button } from '../ui/Button.tsx';
import { Chip } from '../ui/Chip.tsx';
import { Nav } from '../ui/Nav.tsx';
import { Screen } from '../ui/Screen.tsx';
import { BootError, EmptyState, ErrorState, Skeleton } from '../ui/States.tsx';

const SCOPES: [Scope, Key][] = [['day', 'uiScopeDay'], ['region', 'uiScopeRegion'], ['friends', 'uiScopeFriends']];

type Entry = NonNullable<ReturnType<typeof useBoard>['data']>['entries'][number];

/** Top three on a podium (2-1-3, as in Stitch 32), the rest as rows. Fewer than three: rows only. */
function Rows({ entries }: { entries: Entry[] }) {
  const { t } = useI18n();
  const who = (e: Entry) => (e.isMe ? t('uiYou') : e.ownerName);
  const row = (e: Entry) => (
    <li key={e.treeId} className={`flex min-h-row list-none items-center gap-3 rounded-(--radius-base) p-3 ${e.isMe ? 'border-2 border-accent bg-surface-2' : 'bg-surface'}`}>
      <span className="w-6 shrink-0 text-center font-heading text-base font-bold text-muted">{e.rank}</span>
      <BaubleAvatar name={e.ownerName} slot={e.rank} size={40} />
      <span className="min-w-0 flex-1 truncate">{e.title} <span className="text-muted">· {who(e)}</span></span>
      <Chip icon="star">{t('uiBaubles', { n: e.guessCount })}</Chip>
    </li>
  );
  if (entries.length < 3) return <ol className="m-0 flex flex-col gap-2 p-0">{entries.map(row)}</ol>;
  const [first, second, third] = entries as [Entry, Entry, Entry];
  const slot = (e: Entry, h: string, size: number) => (
    <li key={e.treeId} className="flex min-w-0 flex-1 list-none flex-col items-center justify-end gap-2">
      <BaubleAvatar name={e.ownerName} slot={e.rank} size={size} />
      <div className={`flex w-full flex-col items-center justify-center gap-1 rounded-(--radius-base) px-1 text-center ${h} ${e.isMe ? 'border-2 border-accent bg-surface-2' : 'bg-surface'}`}>
        <span className="font-heading text-lg font-bold text-accent-text">{e.rank}</span>
        <span className="w-full truncate text-sm font-semibold">{who(e)}</span>
        <span className="text-sm text-muted">{t('uiBaubles', { n: e.guessCount })}</span>
      </div>
    </li>
  );
  return (
    <>
      <ol className="m-0 mt-3 flex items-end gap-2 p-0">{slot(second, 'min-h-24', 52)}{slot(first, 'min-h-32', 64)}{slot(third, 'min-h-20', 52)}</ol>
      <ol start={4} className="m-0 flex flex-col gap-2 p-0">{entries.slice(3).map(row)}</ol>
    </>
  );
}

export function Board() {
  const { t } = useI18n();
  const { boot, retry } = useBoot();
  const [scope, setScope] = useState<Scope>('day');
  const board = useBoard(scope, boot.status === 'ready');
  const me = useMe(boot.status === 'ready' && scope === 'region');
  const navigate = useNavigate();
  if (boot.status === 'error' || boot.status === 'no-telegram') return <BootError boot={boot} retry={retry} />;
  return (
    <>
      <Screen title={t('uiLeaderboard')}>
        <Radio.Root value={scope} onValueChange={(v) => setScope(v as Scope)} aria-label={t('uiLeaderboard')} className="flex gap-1 rounded-full bg-surface p-1">
          {SCOPES.map(([v, k]) => <Radio.Item key={v} value={v} className="press min-h-12 min-w-0 flex-1 truncate rounded-full px-2 text-sm font-bold text-muted data-[state=checked]:bg-accent data-[state=checked]:text-accent-ink">{t(k)}</Radio.Item>)}
        </Radio.Root>
        {scope === 'region' && me.data && !me.data.region && <Button variant="ghost" icon="globe" onClick={() => navigate('/region')}>{t('uiRegionPickCta')}</Button>}
        {board.isPending ? <Skeleton rows={5} /> : board.error ? <ErrorState error={board.error} onRetry={() => void board.refetch()} /> : board.data!.entries.length === 0 ? <EmptyState text={t('uiBoardEmpty')} /> : (
          <Rows entries={board.data!.entries} />
        )}
      </Screen>
      <Nav />
    </>
  );
}
