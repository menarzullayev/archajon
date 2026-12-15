import { useState } from 'react';
import type { Role } from '../api/admin.ts';
import { useI18n } from '../i18n/index.tsx';
import { MATRIX, ROLES, ROLE_LETTER } from '../auth/matrix.ts';
import { Act } from '../ui/Act.tsx';
import { Card, Field, fmt, Input, Row, RiskBadge, Select, Table } from '../ui/kit.tsx';
import { List } from '../ui/List.tsx';

interface Admin { userId: number; role: Role; grantedBy: number | null; grantedAt: string }

export function Roles() {
  const { t } = useI18n();
  const [uid, setUid] = useState('');
  const [role, setRole] = useState<Role>('support');
  const u = Number(uid);
  const ok = Number.isInteger(u) && u > 0;
  const rows = Object.entries(MATRIX);
  return (
    <>
      <Card title={t('rlAdmins')}>
        <Row>
          <Field label={t('userId')}>{(i) => <Input id={i} inputMode="numeric" value={uid} onChange={(e) => setUid(e.target.value)} />}</Field>
          <Field label={t('roleLabel')}>{(i) => <Select id={i} value={role} onChange={(e) => setRole(e.target.value as Role)}>{ROLES.map((r) => <option key={r} value={r}>{t(`role_${r}`)}</option>)}</Select>}</Field>
          <Act name="admin.role_set" input={{ userId: u, role }} title={t('rlSet')} variant="danger" disabled={!ok}>{t('rlSet')}</Act>
          <Act name="admin.role_remove" input={{ userId: u }} title={t('rlRemove')} variant="ghost" disabled={!ok}>{t('rlRemove')}</Act>
        </Row>
        <List<Admin> name="admin.roles_list" pick={(r: { admins: Admin[] }) => r.admins} rowKey={(r) => r.userId}
          cols={[{ h: t('user'), c: (r) => r.userId }, { h: t('roleLabel'), c: (r) => t(`role_${r.role}`) }, { h: t('rlGrantedBy'), c: (r) => r.grantedBy ?? '—' }, { h: t('rlGranted'), c: (r) => fmt(r.grantedAt) }]} />
      </Card>
      <Card title={t('rlMatrix')}>
        <p className="m-0 text-sm text-muted">{t('rlNote')}</p>
        <Table rows={rows} rowKey={([n]) => n} cols={[
          { h: t('lgAction'), c: ([n]) => <code>{n}</code> }, { h: t('rlRisk'), c: ([, [risk]]) => <RiskBadge risk={risk} /> },
          ...ROLES.map((r) => ({ h: t(`role_${r}`), c: ([, [, who]]: [string, [string, string]]) => (who.includes(ROLE_LETTER[r]) ? <span aria-label={t('yes')}>✓</span> : <span aria-label={t('no')} className="text-muted">–</span>) })),
        ]} />
      </Card>
    </>
  );
}
