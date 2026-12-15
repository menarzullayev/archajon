import { useState } from 'react';
import { useRead } from '../api/admin.ts';
import { useAuth } from '../auth/AuthProvider.tsx';
import { useI18n } from '../i18n/index.tsx';
import { Badge, Card, ErrorBox, Field, Loading, Select } from '../ui/kit.tsx';

interface Stats { live: { users: number; newToday: number; banned: number; trees: number }; rollups: { day: string; metric: string; dim: string; value: number }[]; funnel: { name: string; events: number; people: number }[] }
export interface Status { services: Record<string, boolean>; schedules: { name: string }[]; failedSchedules: string[]; backups: { kind: string; lastOkAt: string | null; failures7d: number }[] }

export const Kpi = ({ label, value }: { label: string; value: number | string }) => (
  <div className="rounded-(--radius-base) border border-line bg-surface p-4"><div className="text-sm text-muted">{label}</div><div className="font-heading text-3xl font-bold">{value}</div></div>
);

/** Bars per day for one metric (dims summed): plain SVG, no chart library (bundle budget). */
export function Bars({ points, label }: { points: { x: string; y: number }[]; label: string }) {
  const max = Math.max(1, ...points.map((p) => p.y));
  const w = 100 / Math.max(1, points.length);
  return (
    <svg role="img" aria-label={label} viewBox="0 0 100 40" preserveAspectRatio="none" className="h-40 w-full">
      {points.map((p, i) => <rect key={p.x} x={i * w + w * 0.1} width={w * 0.8} y={40 - (p.y / max) * 38} height={(p.y / max) * 38} className="fill-primary"><title>{`${p.x}: ${p.y}`}</title></rect>)}
    </svg>
  );
}

function StatsPanel() {
  const { t } = useI18n();
  const [days, setDays] = useState(7);
  const [metric, setMetric] = useState('');
  const q = useRead<Stats>('extras.owner_stats', { days });
  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;
  const { live, rollups, funnel } = q.data;
  const metrics = [...new Set(rollups.map((r) => r.metric))];
  const m = metric || metrics[0] || '';
  const byDay = new Map<string, number>();
  for (const r of rollups) if (r.metric === m) byDay.set(r.day, (byDay.get(r.day) ?? 0) + r.value);
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label={t('dashUsers')} value={live.users} /><Kpi label={t('dashNew')} value={live.newToday} /><Kpi label={t('dashBanned')} value={live.banned} /><Kpi label={t('dashTrees')} value={live.trees} />
      </div>
      <Card title={t('dashMetrics')}>
        <div className="flex flex-wrap gap-3">
          <Field label={t('dashDays')}>{(id) => <Select id={id} value={days} onChange={(e) => setDays(Number(e.target.value))}>{[7, 30, 90].map((d) => <option key={d} value={d}>{d}</option>)}</Select>}</Field>
          {metrics.length > 0 && <Field label={t('dashMetrics')}>{(id) => <Select id={id} value={m} onChange={(e) => setMetric(e.target.value)}>{metrics.map((x) => <option key={x}>{x}</option>)}</Select>}</Field>}
        </div>
        <Bars label={m} points={[...byDay].sort(([a], [b]) => a.localeCompare(b)).map(([x, y]) => ({ x, y }))} />
      </Card>
      {funnel.length > 0 && <Card title={t('dashFunnel')}>{funnel.map((f) => <div key={f.name} className="flex justify-between border-b border-line py-1"><span>{f.name}</span><span className="font-semibold">{f.people} / {f.events}</span></div>)}</Card>}
    </>
  );
}

export function StatusPanel() {
  const { t } = useI18n();
  const q = useRead<Status>('system.status');
  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;
  const { services, failedSchedules } = q.data;
  return (
    <Card title={t('dashServices')}>
      <div className="flex flex-wrap gap-2">{Object.entries(services).map(([k, ok]) => <Badge key={k} tone={ok ? 'ok' : 'bad'}>{k}</Badge>)}</div>
      <div>{t('dashFailed')}: {failedSchedules.length === 0 ? t('dashAllOk') : failedSchedules.join(', ')}</div>
    </Card>
  );
}

export function Dashboard() {
  const { can } = useAuth();
  return <>{can('extras.owner_stats') && <StatsPanel />}{can('system.status') && <StatusPanel />}</>;
}
