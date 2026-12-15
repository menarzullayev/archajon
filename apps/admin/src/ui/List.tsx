import { useState, type ReactNode } from 'react';
import { useRead } from '../api/admin.ts';
import { useI18n } from '../i18n/index.tsx';
import { Empty, ErrorBox, Loading, MoreButton, Table, usePage, type Col } from './kit.tsx';

interface Props<T> {
  /** read action */
  name: string; base?: Record<string, unknown>;
  /** rows out of the action's result */
  pick: (r: never) => T[];
  cols: Col<T>[]; rowKey: (r: T) => string | number;
  /** true: the action takes `limit` and the list asks the API for more (Load more raises it). false: the API returns everything, the page slices it. */
  server?: boolean; step?: number; max?: number; empty?: string; footer?: ReactNode;
}
/** A list with the API's pagination (`limit`; the admin API has no cursor yet, see docs/admin/UI-GAPS.md). */
export function List<T>({ name, base = {}, pick, cols, rowKey, server = false, step = 20, max = 100, empty }: Props<T>) {
  const page = usePage(step, max);
  const [shownN, setShownN] = useState(step);
  const q = useRead<never>(name, server ? { ...base, limit: page.limit } : base, true, server);
  const { t } = useI18n();
  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;
  const all = pick(q.data) ?? [];   // a malformed answer shows the empty state, not a white screen
  const rows = server ? all : all.slice(0, shownN);
  return (
    <div className="flex flex-col gap-3" aria-label={name}>
      {rows.length === 0 ? <Empty {...(empty ? { text: empty } : {})} /> : <Table rows={rows} cols={cols} rowKey={rowKey} />}
      {rows.length > 0 && (server
        ? <MoreButton shown={rows.length} can={page.canMore(all.length)} onMore={page.more} />
        : <MoreButton shown={rows.length} can={all.length > shownN} onMore={() => setShownN((n) => n + step)} />)}
      <span className="sr-only">{t('shown', { n: rows.length })}</span>
    </div>
  );
}
