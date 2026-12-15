import { useState } from 'react';
import { useRead } from '../api/admin.ts';
import { useAuth } from '../auth/AuthProvider.tsx';
import { useI18n } from '../i18n/index.tsx';
import { Act, kv } from '../ui/Act.tsx';
import { Badge, Button, Card, Empty, ErrorBox, Field, fmt, Input, Loading, Row } from '../ui/kit.tsx';
import { List } from '../ui/List.tsx';

interface Hit { id: number; name: string | null; username: string | null; banned: boolean }
interface UserCard { id: number; name: string | null; username: string | null; language: string | null; region: string | null; country: string | null; ageBand: string | null; createdAt: string; lastSeenAt: string | null; banned: boolean; deleted: boolean; trees: number; letters: number; moderationActions: number; reportsAgainst: number }
interface Shown { firstName: string | null; lastName: string | null; username: string | null; referrerId: number | null; premium: boolean | null; bans: { reason: string; startsAt: string; expiresAt: string | null; liftedAt: string | null }[] }

function Card_({ id }: { id: number }) {
  const { t } = useI18n();
  const { can } = useAuth();
  const [shown, setShown] = useState<Shown | null>(null);
  const [hours, setHours] = useState('');
  const [amount, setAmount] = useState('');
  const q = useRead<UserCard>('users.card', { userId: id });
  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;
  const u = q.data;
  const h = hours.trim() === '' ? null : Number(hours);
  const hoursOk = h === null || (Number.isInteger(h) && h >= 1 && h <= 8760);
  const amt = Number(amount);
  const amtOk = Number.isInteger(amt) && amt !== 0 && Math.abs(amt) <= 500;
  return (
    <Card title={`#${u.id}`}>
      <div>
        {kv(t('usName'), shown ? `${shown.firstName ?? ''} ${shown.lastName ?? ''}` : u.name)}{kv(t('usUsername'), shown ? shown.username : u.username)}
        {kv(t('lang'), u.language)}{kv(t('usRegion'), u.region)}{kv(t('usCountry'), u.country)}{kv(t('usAge'), u.ageBand)}
        {kv(t('usCreated'), fmt(u.createdAt))}{kv(t('usLastSeen'), fmt(u.lastSeenAt))}{kv(t('usTrees'), u.trees)}{kv(t('usLetters'), u.letters)}{kv(t('usModActs'), u.moderationActions)}{kv(t('usReports'), u.reportsAgainst)}
        {kv(t('usBanned'), u.banned ? <Badge tone="bad">{t('yes')}</Badge> : t('no'))}
      </div>
      <p className="m-0 text-sm text-muted">{shown ? t('usShown') : t('usMasked')}</p>
      <Row>
        <Act name="users.card_show" input={{ userId: id }} title={t('usShow')} onDone={(r) => setShown(r as Shown)} variant="ghost">{t('usShow')}</Act>
        <Act name="users.unban" input={{ userId: id }} title={t('usUnban')} variant="ghost" disabled={!u.banned}>{t('usUnban')}</Act>
        <Act name="users.revoke_sessions" input={{ userId: id }} title={t('usRevoke')} variant="ghost">{t('usRevoke')}</Act>
        <Act name="users.force_export" input={{ userId: id }} title={t('usExport')} variant="ghost">{t('usExport')}</Act>
        <Act name="users.force_deletion" input={{ userId: id }} title={t('usDelete')} variant="danger">{t('usDelete')}</Act>
      </Row>
      {can('users.ban') && (
        <Row>
          <Field label={t('usBanHours')}>{(i) => <Input id={i} inputMode="numeric" value={hours} onChange={(e) => setHours(e.target.value)} />}</Field>
          <Act name="users.ban" input={{ userId: id, hours: h }} title={t('usBan')} variant="danger" disabled={!hoursOk || u.banned}>{t('usBan')}</Act>
        </Row>
      )}
      {can('finance.points_adjust') && (
        <Row>
          <Field label={t('usAmount')}>{(i) => <Input id={i} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />}</Field>
          <Act name="finance.points_adjust" input={{ userId: id, amount: amt }} title={t('usAdjust')} variant="danger" disabled={!amtOk}>{t('usAdjust')}</Act>
        </Row>
      )}
      {can('moderation.history') && (<><h3 className="text-base">{t('usHistory')}</h3>
        <List<Hist> name="moderation.history" base={{ userId: id }} server pick={(r: { actions: Hist[] }) => r.actions} rowKey={(r) => r.id}
          cols={[{ h: t('date'), c: (r) => fmt(r.createdAt) }, { h: t('mdAction'), c: (r) => r.kind }, { h: t('reason'), c: (r) => r.reason }]} /></>)}
    </Card>
  );
}
interface Hist { id: number; kind: string; reason: string; createdAt: string }

export function Users() {
  const { t } = useI18n();
  const { can } = useAuth();
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<number | null>(null);
  const hits = useRead<{ users: Hit[] }>('users.search', { q }, q !== '');
  return (
    <>
      <form className="flex flex-wrap items-end gap-3" role="search" onSubmit={(e) => { e.preventDefault(); setQ(text.trim()); setSel(null); }}>
        <Field label={t('search')}>{(i) => <Input id={i} value={text} maxLength={64} placeholder={t('usSearchPh')} onChange={(e) => setText(e.target.value)} />}</Field>
        <Button type="submit" disabled={text.trim() === ''}>{t('search')}</Button>
      </form>
      {hits.isFetching && <Loading />}
      {hits.isError && <ErrorBox error={hits.error} onRetry={() => void hits.refetch()} />}
      {hits.data && ((hits.data.users ?? []).length === 0 ? <Empty text={t('usNotFound')} /> : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {(hits.data.users ?? []).map((u) => (
            <li key={u.id}><button type="button" onClick={() => setSel(u.id)} className="flex min-h-12 w-full items-center justify-between rounded-(--radius-base) border border-line bg-surface px-3 text-start">
              <span>#{u.id} · {u.name ?? '—'} {u.username ? `@${u.username}` : ''}</span>{u.banned && <Badge tone="bad">{t('usBanned')}</Badge>}</button></li>
          ))}
        </ul>
      ))}
      {sel !== null && <Card_ id={sel} />}
      {can('users.requests') && (
        <Card title={t('usRequests')}>
          <RequestLists />
        </Card>
      )}
    </>
  );
}
interface Reqs { deletions: { id: number; userId: number; status: string; graceUntil: string }[]; exports: { id: string; userId: number; status: string; requestedAt: string }[] }
function RequestLists() {
  const { t } = useI18n();
  const q = useRead<Reqs>('users.requests', { limit: 50 });
  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorBox error={q.error} />;
  const { deletions = [], exports = [] } = q.data;
  if (deletions.length + exports.length === 0) return <Empty />;
  return <ul className="m-0 flex list-none flex-col gap-1 p-0">
    {deletions.map((d) => <li key={`d${d.id}`}>{t('usDeletions')}: #{d.userId} · {d.status} · {fmt(d.graceUntil)}</li>)}
    {exports.map((x) => <li key={`e${x.id}`}>{t('usExports')}: #{x.userId} · {x.status} · {fmt(x.requestedAt)}</li>)}
  </ul>;
}
