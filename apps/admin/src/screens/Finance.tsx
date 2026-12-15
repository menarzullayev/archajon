import { useState } from 'react';
import { useRead } from '../api/admin.ts';
import { useI18n } from '../i18n/index.tsx';
import { Act } from '../ui/Act.tsx';
import { AutoTable, Badge, Card, ErrorBox, Field, fmt, Input, Loading, Row, Select } from '../ui/kit.tsx';
import { List } from '../ui/List.tsx';
import { useTabs } from '../ui/useTabs.tsx';

interface Refund { id: number; telegramChargeId: string; userId: number; reason: string | null; status: string; createdAt: string }
interface MarathonFlag { id: number; ownerId: number; marathonId: number; day: string; reason: string; details: Record<string, number>; status: string; createdAt: string }
interface Flag { id: number; userId: number; kind: string; score: number; status: string; createdAt: string }
interface Promo { code: string; rewardPoints: number; maxUses: number | null; used: number; validTo: string | null; active: boolean }
const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

function Refunds() {
  const { t } = useI18n();
  const [status, setStatus] = useState('requested');
  const opts = [['requested', t('fnRequested')], ['approved', t('fnApproved')], ['rejected', t('fnRejected')], ['refund_pending', t('fnPending')], ['refunded', t('fnRefunded')], ['failed', t('fnFailed')]];
  return (
    <>
      <Field label={t('status')}>{(i) => <Select id={i} value={status} onChange={(e) => setStatus(e.target.value)}>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</Field>
      <List<Refund> name="finance.refunds_list" base={{ status }} pick={(r: { requests: Refund[] }) => r.requests} rowKey={(r) => r.id}
        cols={[{ h: t('id'), c: (r) => `#${r.id}` }, { h: t('user'), c: (r) => r.userId }, { h: t('fnCharge'), c: (r) => r.telegramChargeId }, { h: t('reason'), c: (r) => r.reason ?? '—' }, { h: t('date'), c: (r) => fmt(r.createdAt) },
          { h: '', c: (r) => status === 'requested' && <Row><Act name="finance.refund_approve" input={{ id: r.id }} title={`${t('fnApprove')} #${r.id}`}>{t('fnApprove')}</Act><Act name="finance.refund_reject" input={{ id: r.id }} title={`${t('fnReject')} #${r.id}`} variant="ghost">{t('fnReject')}</Act></Row> }]} />
    </>
  );
}
function Flags() {
  const { t } = useI18n();
  const [status, setStatus] = useState('open');
  return (
    <>
      <Field label={t('status')}>{(i) => <Select id={i} value={status} onChange={(e) => setStatus(e.target.value)}><option value="open">{t('fnOpen')}</option><option value="confirmed">{t('fnConfirmFlag')}</option><option value="dismissed">{t('fnDismiss')}</option></Select>}</Field>
      <List<Flag> name="finance.flags_list" base={{ status }} pick={(r: { flags: Flag[] }) => r.flags} rowKey={(r) => r.id}
        cols={[{ h: t('id'), c: (r) => `#${r.id}` }, { h: t('user'), c: (r) => r.userId }, { h: t('fnFlagKind'), c: (r) => r.kind }, { h: t('fnScore'), c: (r) => r.score }, { h: t('date'), c: (r) => fmt(r.createdAt) },
          { h: '', c: (r) => status === 'open' && <Row><Act name="finance.flag_review" input={{ id: r.id, status: 'confirmed' }} title={`${t('fnConfirmFlag')} #${r.id}`}>{t('fnConfirmFlag')}</Act><Act name="finance.flag_review" input={{ id: r.id, status: 'dismissed' }} title={`${t('fnDismiss')} #${r.id}`} variant="ghost">{t('fnDismiss')}</Act></Row> }]} />
      <h3 className="mt-4 text-sm font-semibold">{t('fnMarathonFlags')}</h3>
      <List<MarathonFlag> name="finance.flags_list" base={{ status }} pick={(r: { marathonFlags?: MarathonFlag[] }) => r.marathonFlags ?? []} rowKey={(r) => r.id}
        cols={[{ h: t('id'), c: (r) => `#${r.id}` }, { h: t('user'), c: (r) => r.ownerId }, { h: t('date'), c: (r) => r.day }, { h: t('fnFlagKind'), c: (r) => r.reason }, { h: t('fnScore'), c: (r) => Object.entries(r.details).map(([k, v]) => `${k} ${v}`).join(', ') },
          { h: '', c: (r) => status === 'open' && <Row><Act name="finance.marathon_flag_review" input={{ id: r.id, status: 'confirmed' }} title={`${t('fnConfirmFlag')} #${r.id}`}>{t('fnConfirmFlag')}</Act><Act name="finance.marathon_flag_review" input={{ id: r.id, status: 'dismissed' }} title={`${t('fnDismiss')} #${r.id}`} variant="ghost">{t('fnDismiss')}</Act></Row> }]} />
    </>
  );
}
function Revenue() {
  const { t } = useI18n();
  const [from, setFrom] = useState(daysAgo(30));
  const [to, setTo] = useState(today());
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to;
  const q = useRead<{ revenue: Record<string, unknown>[]; refunds: Record<string, unknown>[] }>('finance.report_revenue', { from, to }, ok);
  const subs = useRead<{ subscriptions: { month: string; kind: string; events: number }[] }>('finance.report_subscriptions');
  return (
    <>
      <Row>
        <Field label={t('fnFrom')}>{(i) => <Input id={i} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
        <Field label={t('fnTo')}>{(i) => <Input id={i} type="date" value={to} onChange={(e) => setTo(e.target.value)} />}</Field>
      </Row>
      {q.isPending && ok ? <Loading /> : q.isError ? <ErrorBox error={q.error} /> : q.data && <><Card title={t('fnRevenue')}><AutoTable rows={q.data.revenue} /></Card><Card title={t('fnRefunds')}><AutoTable rows={q.data.refunds} /></Card></>}
      <Card title={t('fnSubs')}>{subs.isError ? <ErrorBox error={subs.error} /> : subs.data ? <AutoTable rows={subs.data.subscriptions} /> : <Loading />}</Card>
    </>
  );
}
function Adjust() {
  const { t } = useI18n();
  const [uid, setUid] = useState('');
  const [amount, setAmount] = useState('');
  const u = Number(uid), a = Number(amount);
  const ok = Number.isInteger(u) && u > 0 && Number.isInteger(a) && a !== 0 && Math.abs(a) <= 500;
  return (
    <Card title={t('fnAdjust')}>
      <p className="m-0 text-muted">{t('fnAdjustNote')}</p>
      <Row>
        <Field label={t('userId')}>{(i) => <Input id={i} inputMode="numeric" value={uid} onChange={(e) => setUid(e.target.value)} />}</Field>
        <Field label={t('fnAmount')}>{(i) => <Input id={i} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />}</Field>
        <Act name="finance.points_adjust" input={{ userId: u, amount: a }} title={t('fnAdjust')} variant="danger" disabled={!ok}>{t('fnAdjust')}</Act>
      </Row>
    </Card>
  );
}
function Promos() {
  const { t } = useI18n();
  const [code, setCode] = useState('');
  const [reward, setReward] = useState('10');
  const [max, setMax] = useState('');
  const [days, setDays] = useState('');
  const num = (s: string) => (s.trim() === '' ? null : Number(s));
  const r = Number(reward), m = num(max), d = num(days);
  const ok = /^[A-Z0-9_-]{4,32}$/.test(code) && Number.isInteger(r) && r >= 1 && r <= 100 && (m === null || (Number.isInteger(m) && m >= 1)) && (d === null || (Number.isInteger(d) && d >= 1 && d <= 365));
  return (
    <>
      <Card title={t('create')}>
        <Row>
          <Field label={t('fnCode')}>{(i) => <Input id={i} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />}</Field>
          <Field label={t('fnReward')}>{(i) => <Input id={i} inputMode="numeric" value={reward} onChange={(e) => setReward(e.target.value)} />}</Field>
          <Field label={t('fnMaxUses')}>{(i) => <Input id={i} inputMode="numeric" value={max} onChange={(e) => setMax(e.target.value)} />}</Field>
          <Field label={t('fnValidDays')}>{(i) => <Input id={i} inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} />}</Field>
          <Act name="extras.promo_create" input={{ code, rewardPoints: r, maxUses: m, validDays: d }} title={`${t('create')} ${code}`} disabled={!ok}>{t('create')}</Act>
        </Row>
      </Card>
      <List<Promo> name="extras.promo_list" pick={(x: { promos: Promo[] }) => x.promos} rowKey={(x) => x.code}
        cols={[{ h: t('fnCode'), c: (x) => x.code }, { h: t('fnReward'), c: (x) => x.rewardPoints }, { h: t('fnUsed'), c: (x) => `${x.used}${x.maxUses ? ` / ${x.maxUses}` : ''}` }, { h: t('date'), c: (x) => fmt(x.validTo) },
          { h: t('status'), c: (x) => <Badge tone={x.active ? 'ok' : 'muted'}>{x.active ? t('on') : t('off')}</Badge> },
          { h: '', c: (x) => x.active && <Act name="extras.promo_deactivate" input={{ code: x.code }} title={`${t('fnDeactivate')} ${x.code}`} variant="ghost">{t('fnDeactivate')}</Act> }]} />
    </>
  );
}

export function Finance() {
  const { t } = useI18n();
  const { value, bar } = useTabs([
    { id: 'refunds', label: t('fnRefunds'), need: 'finance.refunds_list' }, { id: 'flags', label: t('fnFlags'), need: 'finance.flags_list' }, { id: 'revenue', label: t('fnRevenue'), need: 'finance.report_revenue' },
    { id: 'adjust', label: t('fnAdjust'), need: 'finance.points_adjust' }, { id: 'promos', label: t('fnPromos'), need: 'extras.promo_list' },
  ], t('navFinance'));
  return <>{bar}{value === 'refunds' && <Refunds />}{value === 'flags' && <Flags />}{value === 'revenue' && <Revenue />}{value === 'adjust' && <Adjust />}{value === 'promos' && <Promos />}</>;
}
