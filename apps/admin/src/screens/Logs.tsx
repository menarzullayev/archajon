import { useState } from 'react';
import { useI18n } from '../i18n/index.tsx';
import { Field, fmt, Input, Select } from '../ui/kit.tsx';
import { List } from '../ui/List.tsx';
import { useTabs } from '../ui/useTabs.tsx';

interface Audit { id: number; at: string; actorId: number | null; action: string; targetKind: string | null; targetId: string | null; details: unknown }
interface View { id: number; at: string; actorId: number; role: string; kind: string; targetKind: string; targetId: string; reason: string | null }

function ViewLog() {
  const { t } = useI18n();
  const [actor, setActor] = useState('');
  const [kind, setKind] = useState('');
  const a = Number(actor);
  const base = { ...(Number.isInteger(a) && a > 0 ? { actorId: a } : {}), ...(kind ? { kind } : {}) };
  return (
    <>
      <div className="flex flex-wrap gap-3">
        <Field label={t('lgActor')}>{(i) => <Input id={i} inputMode="numeric" value={actor} onChange={(e) => setActor(e.target.value)} />}</Field>
        <Field label={t('lgKind')}>{(i) => <Select id={i} value={kind} onChange={(e) => setKind(e.target.value)}><option value="">{t('all')}</option>{['user_card', 'support_ticket', 'closed_letter', 'letter_media'].map((k) => <option key={k}>{k}</option>)}</Select>}</Field>
      </div>
      <List<View> name="admin.view_log" base={base} server step={50} max={200} pick={(r: { entries: View[] }) => r.entries} rowKey={(r) => r.id}
        cols={[{ h: t('lgAt'), c: (r) => fmt(r.at) }, { h: t('lgActor'), c: (r) => `${r.actorId} (${r.role})` }, { h: t('lgKind'), c: (r) => r.kind }, { h: t('lgTarget'), c: (r) => `${r.targetKind} ${r.targetId}` }, { h: t('reason'), c: (r) => r.reason ?? '—' }]} />
    </>
  );
}
function AuditLog() {
  const { t } = useI18n();
  const [filter, setFilter] = useState('');
  // the audit action takes only `limit`: the filter narrows what was loaded (UI-GAPS: server-side filter)
  return (
    <>
      <Field label={t('lgFilter')}>{(i) => <Input id={i} value={filter} onChange={(e) => setFilter(e.target.value.toLowerCase())} />}</Field>
      <List<Audit> name="admin.audit" server step={50} max={200} pick={(r: { entries: Audit[] }) => r.entries.filter((x) => filter === '' || x.action.toLowerCase().includes(filter) || String(x.actorId).includes(filter))} rowKey={(r) => r.id}
        cols={[{ h: t('lgAt'), c: (r) => fmt(r.at) }, { h: t('lgActor'), c: (r) => r.actorId ?? '—' }, { h: t('lgAction'), c: (r) => r.action }, { h: t('lgTarget'), c: (r) => (r.targetKind ? `${r.targetKind} ${r.targetId}` : '—') },
          { h: t('lgDetails'), c: (r) => <code className="break-all text-sm">{JSON.stringify(r.details)}</code> }]} />
    </>
  );
}
export function Logs() {
  const { t } = useI18n();
  const { value, bar } = useTabs([{ id: 'audit', label: t('lgAudit'), need: 'admin.audit' }, { id: 'view', label: t('lgView'), need: 'admin.view_log' }], t('navLogs'));
  return <>{bar}{value === 'audit' && <AuditLog />}{value === 'view' && <ViewLog />}</>;
}
