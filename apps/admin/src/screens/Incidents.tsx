import { useNavigate, useParams } from 'react-router';
import { useRead } from '../api/admin.ts';
import { useI18n } from '../i18n/index.tsx';
import { Act } from '../ui/Act.tsx';
import { Badge, Button, Card, ErrorBox, fmt, Loading, Row, Select, Field } from '../ui/kit.tsx';
import { List } from '../ui/List.tsx';
import { useState } from 'react';

interface Incident { id: number; title: string; severity: 'critical' | 'degraded' | 'info'; state: string; eventCount: number; firstSeenAt: string; lastSeenAt: string; ackedAt: string | null; mutedUntil: string | null }
interface IncidentDetail extends Incident { detail: string; lastSentAt: string | null; recent: { at: string; detail: string }[] }

const STATES = ['open', 'acknowledged', 'muted', 'resolved'] as const;
const SEV_TONE = { critical: 'bad', degraded: 'warn', info: 'muted' } as const;

/** One incident: when it started, how often it came back, the owner's three actions, and the last reports (the technical detail). */
function IncidentView({ id, onBack }: { id: number; onBack: () => void }) {
  const { t } = useI18n();
  const q = useRead<IncidentDetail>('incidents.get', { id });
  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorBox error={q.error} />;
  const i = q.data;
  const stateKey = { open: 'inStOpen', acknowledged: 'inStAck', muted: 'inStMuted', resolved: 'inStResolved' } as const;
  const sevKey = { critical: 'inSevCritical', degraded: 'inSevDegraded', info: 'inSevInfo' } as const;
  return (
    <Card title={`#${i.id} · ${i.title}`}>
      <Row>
        <Badge tone={SEV_TONE[i.severity]}>{t(sevKey[i.severity])}</Badge>
        <Badge>{t(stateKey[i.state as keyof typeof stateKey] ?? 'inStOpen')}</Badge>
      </Row>
      <p className="m-0">{t('inFirst')}: {fmt(i.firstSeenAt)} · {t('inLast')}: {fmt(i.lastSeenAt)} · {t('inCount')}: {i.eventCount}</p>
      <p className="m-0 break-all text-sm text-muted">{t('inTech')}: {i.detail || '—'}</p>
      <Row>
        <Act name="incidents.ack" input={{ id, action: 'seen' }} title={t('inSeen')} onDone={() => void q.refetch()}>{t('inSeen')}</Act>
        <Act name="incidents.ack" input={{ id, action: 'mute', hours: 1 }} title={t('inMute1')} variant="ghost" onDone={() => void q.refetch()}>{t('inMute1')}</Act>
        <Act name="incidents.ack" input={{ id, action: 'mute', hours: 24 }} title={t('inMute24')} variant="ghost" onDone={() => void q.refetch()}>{t('inMute24')}</Act>
        <Act name="incidents.ack" input={{ id, action: 'resolve' }} title={t('inResolve')} variant="ghost" onDone={() => void q.refetch()}>{t('inResolve')}</Act>
        <Button variant="ghost" onClick={onBack}>←</Button>
      </Row>
      <h3 className="m-0 text-base font-bold">{t('inRecent')}</h3>
      <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm">
        {i.recent.map((r, n) => <li key={n} className="break-all"><span className="text-muted">{fmt(r.at)}</span> {r.detail}</li>)}
      </ul>
    </Card>
  );
}

export function Incidents() {
  const { t } = useI18n();
  const nav = useNavigate();
  const { id } = useParams();
  const [state, setState] = useState('');
  const sel = id ? Number(id) : null;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="flex flex-col gap-3">
        <Field label={t('status')}>{(i) => <Select id={i} value={state} onChange={(e) => setState(e.target.value)}><option value="">{t('all')}</option>{STATES.map((s) => <option key={s} value={s}>{t(({ open: 'inStOpen', acknowledged: 'inStAck', muted: 'inStMuted', resolved: 'inStResolved' } as const)[s])}</option>)}</Select>}</Field>
        <List<Incident> name="incidents.list" base={state ? { state } : {}} pick={(r: { incidents: Incident[] }) => r.incidents} rowKey={(r) => r.id}
          cols={[{ h: t('id'), c: (r) => <Button variant="ghost" onClick={() => nav(`/incidents/${r.id}`)}>#{r.id}</Button> }, { h: t('kind'), c: (r) => <Badge tone={SEV_TONE[r.severity]}>{t(({ critical: 'inSevCritical', degraded: 'inSevDegraded', info: 'inSevInfo' } as const)[r.severity])}</Badge> },
            { h: t('inCount'), c: (r) => r.eventCount }, { h: t('inLast'), c: (r) => fmt(r.lastSeenAt) }, { h: t('status'), c: (r) => r.state }]} />
      </div>
      <div>{sel !== null && Number.isFinite(sel) ? <IncidentView key={sel} id={sel} onBack={() => nav('/incidents')} /> : <p className="m-0 text-muted">{t('inPick')}</p>}</div>
    </div>
  );
}
