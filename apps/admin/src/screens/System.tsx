import { useState } from 'react';
import { useRead } from '../api/admin.ts';
import { PRICES_VERSION } from '@archajon/shared/prices';
import { useI18n } from '../i18n/index.tsx';
import { Act } from '../ui/Act.tsx';
import { Badge, Card, ErrorBox, Field, fmt, Input, Loading, Row, Select, Textarea } from '../ui/kit.tsx';
import { List } from '../ui/List.tsx';
import { useTabs } from '../ui/useTabs.tsx';
import { StatusPanel, type Status } from './Dashboard.tsx';

interface Sched { name: string; cron: string; enabled: boolean; nextRunAt: string | null; lastRunAt: string | null; lastStatus: string | null; lastError: string | null; runCount: number; failCount: number }
interface Backup { kind: string; lastOkAt: string | null; lastRunAt: string | null; failures7d: number }
interface Flag { key: string; enabled: boolean; rolloutPercent: number; updatedAt: string }

function Overview() {
  const { t } = useI18n();
  const q = useRead<Status & { schedules: Sched[]; backups: Backup[] }>('system.status');
  return (
    <>
      <StatusPanel />
      {q.data && (<>
        <Card title={t('sySchedules')}><List<Sched> name="system.status" pick={(r: { schedules: Sched[] }) => r.schedules} rowKey={(r) => r.name}
          cols={[{ h: t('id'), c: (r) => r.name }, { h: 'cron', c: (r) => r.cron }, { h: t('syNext'), c: (r) => fmt(r.nextRunAt) }, { h: t('syLast'), c: (r) => fmt(r.lastRunAt) },
            { h: t('status'), c: (r) => <Badge tone={r.lastStatus === 'failed' ? 'bad' : 'ok'}>{r.lastStatus ?? '—'}</Badge> }, { h: t('syFails'), c: (r) => `${r.failCount}/${r.runCount}` }]} /></Card>
        <Card title={t('syBackups')}><List<Backup> name="system.status" pick={(r: { backups: Backup[] }) => r.backups} rowKey={(r) => r.kind}
          cols={[{ h: t('kind'), c: (r) => r.kind }, { h: t('syOk'), c: (r) => fmt(r.lastOkAt) }, { h: t('syLast'), c: (r) => fmt(r.lastRunAt) }, { h: t('syFails'), c: (r) => r.failures7d }]} /></Card>
      </>)}
    </>
  );
}
function Flags() {
  const { t } = useI18n();
  const [key, setKey] = useState('');
  const [pct, setPct] = useState('');
  const ok = /^[a-z0-9_]{2,48}$/.test(key) && (pct === '' || (Number.isInteger(Number(pct)) && Number(pct) >= 0 && Number(pct) <= 100));
  const extra = pct === '' ? {} : { rolloutPercent: Number(pct) };
  return (
    <>
      <Card title={t('syFlags')}>
        <Row>
          <Field label={t('syKey')}>{(i) => <Input id={i} value={key} onChange={(e) => setKey(e.target.value)} />}</Field>
          <Field label={t('syRollout')}>{(i) => <Input id={i} inputMode="numeric" value={pct} onChange={(e) => setPct(e.target.value)} />}</Field>
          <Act name="system.flag_set" input={{ key, enabled: true, ...extra }} title={`${t('on')} ${key}`} disabled={!ok}>{t('on')}</Act>
          <Act name="system.flag_set" input={{ key, enabled: false, ...extra }} title={`${t('off')} ${key}`} variant="ghost" disabled={!ok}>{t('off')}</Act>
        </Row>
      </Card>
      <List<Flag> name="system.flags_list" pick={(r: { flags: Flag[] }) => r.flags} rowKey={(r) => r.key}
        cols={[{ h: t('syKey'), c: (r) => r.key }, { h: t('status'), c: (r) => <Badge tone={r.enabled ? 'ok' : 'muted'}>{r.enabled ? t('on') : t('off')}</Badge> }, { h: t('syRollout'), c: (r) => r.rolloutPercent }, { h: t('date'), c: (r) => fmt(r.updatedAt) }]} />
    </>
  );
}
function Config() {
  const { t } = useI18n();
  const q = useRead<{ config: { key: string; value: unknown; version: number }[]; allowedKeys: string[] }>('system.config_list');
  const [key, setKey] = useState('');
  const [raw, setRaw] = useState('');
  let value: unknown; let valid = true;
  try { value = JSON.parse(raw); } catch { valid = false; }
  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorBox error={q.error} />;
  const k = key || q.data.allowedKeys[0] || '';
  return (
    <>
      <Card title={t('syConfig')}>
        <Row>
          <Field label={t('syKey')}>{(i) => <Select id={i} value={k} onChange={(e) => setKey(e.target.value)}>{q.data.allowedKeys.map((a) => <option key={a}>{a}</option>)}</Select>}</Field>
          <Field label={t('syValue')}>{(i) => <Input id={i} value={raw} onChange={(e) => setRaw(e.target.value)} />}</Field>
          <Act name="system.config_set" input={{ key: k, value }} title={`${t('syConfig')}: ${k}`} variant="danger" disabled={!valid || raw === ''}>{t('save')}</Act>
        </Row>
      </Card>
      <List<{ key: string; value: unknown; version: number }> name="system.config_list" pick={(r: { config: { key: string; value: unknown; version: number }[] }) => r.config} rowKey={(r) => r.key}
        cols={[{ h: t('syKey'), c: (r) => r.key }, { h: t('syValue'), c: (r) => JSON.stringify(r.value) }, { h: t('ctVersion'), c: (r) => r.version }]} />
    </>
  );
}
function Broadcast() {
  const { t } = useI18n();
  const [text, setText] = useState('');
  const [lang, setLang] = useState('');
  return (
    <Card title={t('syBroadcast')}>
      <Field label={t('syText')}>{(i) => <Textarea id={i} value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} />}</Field>
      <Row>
        <Field label={t('syLang')}>{(i) => <Select id={i} value={lang} onChange={(e) => setLang(e.target.value)}><option value="">{t('all')}</option><option>uz</option><option>ru</option><option>en</option></Select>}</Field>
        <Act name="extras.broadcast" input={{ text: text.trim(), lang: lang || null }} title={t('syBroadcast')} variant="danger" disabled={text.trim() === ''}>{t('send')}</Act>
      </Row>
    </Card>
  );
}
function Prices() {
  const { t } = useI18n();
  return (
    <Card title={t('syPrices')}>
      <p className="m-0 text-muted">{t('syPricesNote')}</p>
      <Row><span>{t('syVersion')}: <strong>{PRICES_VERSION}</strong></span><Act name="extras.prices_apply" input={{ pricesVersion: PRICES_VERSION }} title={t('syPrices')} variant="danger">{t('apply')}</Act></Row>
    </Card>
  );
}
export function System() {
  const { t } = useI18n();
  const { value, bar } = useTabs([
    { id: 'status', label: t('syStatus'), need: 'system.status' }, { id: 'flags', label: t('syFlags'), need: 'system.flags_list' }, { id: 'config', label: t('syConfig'), need: 'system.config_list' },
    { id: 'broadcast', label: t('syBroadcast'), need: 'extras.broadcast' }, { id: 'prices', label: t('syPrices'), need: 'extras.prices_apply' },
  ], t('navSystem'));
  return <>{bar}{value === 'status' && <Overview />}{value === 'flags' && <Flags />}{value === 'config' && <Config />}{value === 'broadcast' && <Broadcast />}{value === 'prices' && <Prices />}</>;
}
