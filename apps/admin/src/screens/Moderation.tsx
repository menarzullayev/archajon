import { useState } from 'react';
import { useI18n } from '../i18n/index.tsx';
import { Act } from '../ui/Act.tsx';
import { Card, Field, fmt, Input, Row, Select } from '../ui/kit.tsx';
import { List } from '../ui/List.tsx';
import { useTabs } from '../ui/useTabs.tsx';

interface Appeal { id: number; userId: number; body: string; status: string; createdAt: string; actionKind: string; actionReason: string }
interface MReport { id: number; reporterId: number; targetKind: string; targetId: string; reason: string; details: string | null; status: string; createdAt: string }
interface Hist { id: number; kind: string; targetKind: string; targetId: string; actorId: number; reason: string; createdAt: string }

function Appeals() {
  const { t } = useI18n();
  const [status, setStatus] = useState('open');
  return (
    <>
      <Field label={t('status')}>{(i) => <Select id={i} value={status} onChange={(e) => setStatus(e.target.value)}><option value="open">{t('open')}</option><option value="accepted">{t('mdAccept')}</option><option value="rejected">{t('mdDecline')}</option></Select>}</Field>
      <List<Appeal> name="moderation.appeals_list" base={{ status }} server pick={(r: { appeals: Appeal[] }) => r.appeals} rowKey={(r) => r.id}
        cols={[{ h: t('id'), c: (r) => `#${r.id}` }, { h: t('user'), c: (r) => r.userId }, { h: t('mdAction'), c: (r) => `${r.actionKind}: ${r.actionReason}` }, { h: t('mdBody'), c: (r) => r.body }, { h: t('date'), c: (r) => fmt(r.createdAt) },
          { h: '', c: (r) => r.status === 'open' && <Row><Act name="moderation.appeal_decide" input={{ id: r.id, accept: true }} title={`${t('mdAccept')} #${r.id}`}>{t('mdAccept')}</Act><Act name="moderation.appeal_decide" input={{ id: r.id, accept: false }} title={`${t('mdDecline')} #${r.id}`} variant="ghost">{t('mdDecline')}</Act></Row> }]} />
    </>
  );
}
function Letters() {
  const { t } = useI18n();
  const [id, setId] = useState('');
  const [out, setOut] = useState<unknown>(null);
  const n = Number(id);
  const ok = Number.isInteger(n) && n > 0;
  return (
    <Card title={t('mdLetters')}>
      <p className="m-0 text-muted">{t('mdOpenOnly')}</p>
      <Row>
        <Field label={t('mdLetterId')}>{(i) => <Input id={i} inputMode="numeric" value={id} onChange={(e) => { setId(e.target.value); setOut(null); }} />}</Field>
        <Act name="moderation.letter_show" input={{ letterId: n }} title={t('mdShowLetter')} onDone={setOut} disabled={!ok}>{t('mdShowLetter')}</Act>
        <Act name="moderation.media_show" input={{ letterId: n }} title={t('mdShowMedia')} onDone={setOut} variant="ghost" disabled={!ok}>{t('mdShowMedia')}</Act>
      </Row>
      {out !== null && <pre data-testid="reveal" className="m-0 overflow-auto rounded-(--radius-base) bg-surface-2 p-3 text-sm">{JSON.stringify(out, null, 2)}</pre>}
    </Card>
  );
}
function Bulk() {
  const { t } = useI18n();
  const [ids, setIds] = useState('');
  const [hours, setHours] = useState('');
  const list = ids.split(',').map((s) => s.trim()).filter(Boolean).map(Number);
  const h = hours.trim() === '' ? null : Number(hours);
  const ok = list.length >= 2 && list.length <= 100 && list.every((x) => Number.isInteger(x) && x > 0) && new Set(list).size === list.length && (h === null || (Number.isInteger(h) && h >= 1 && h <= 8760));
  return (
    <Card title={t('mdBulk')}>
      <Field label={t('mdIds')}>{(i) => <Input id={i} value={ids} onChange={(e) => setIds(e.target.value)} />}</Field>
      <Row>
        <Field label={t('usBanHours')}>{(i) => <Input id={i} inputMode="numeric" value={hours} onChange={(e) => setHours(e.target.value)} />}</Field>
        <Act name="moderation.bulk_ban" input={{ userIds: list, hours: h }} title={t('mdBulk')} variant="danger" disabled={!ok}>{t('usBan')}</Act>
      </Row>
    </Card>
  );
}
export function Moderation() {
  const { t } = useI18n();
  const { value, bar } = useTabs([
    { id: 'appeals', label: t('mdAppeals'), need: 'moderation.appeals_list' }, { id: 'reports', label: t('mdReports'), need: 'moderation.reports_list' }, { id: 'history', label: t('mdHistory'), need: 'moderation.history' },
    { id: 'letters', label: t('mdLetters'), need: 'moderation.letter_show' }, { id: 'bulk', label: t('mdBulk'), need: 'moderation.bulk_ban' },
  ], t('navModeration'));
  return <>{bar}{value === 'appeals' && <Appeals />}
    {value === 'reports' && <List<MReport> name="moderation.reports_list" pick={(r: { reports: MReport[] }) => r.reports} rowKey={(r) => r.id}
      cols={[{ h: t('id'), c: (r) => `#${r.id}` }, { h: t('ctTarget'), c: (r) => `${r.targetKind} ${r.targetId}` }, { h: t('reason'), c: (r) => r.reason }, { h: t('ctComment'), c: (r) => r.details ?? '—' }, { h: t('status'), c: (r) => r.status }, { h: t('date'), c: (r) => fmt(r.createdAt) }]} />}
    {value === 'history' && <List<Hist> name="moderation.history" server pick={(r: { actions: Hist[] }) => r.actions} rowKey={(r) => r.id}
      cols={[{ h: t('date'), c: (r) => fmt(r.createdAt) }, { h: t('mdAction'), c: (r) => r.kind }, { h: t('mdSubject'), c: (r) => `${r.targetKind} ${r.targetId}` }, { h: t('mdActor'), c: (r) => r.actorId }, { h: t('reason'), c: (r) => r.reason }]} />}
    {value === 'letters' && <Letters />}{value === 'bulk' && <Bulk />}</>;
}
