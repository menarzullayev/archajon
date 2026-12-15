import { useState } from 'react';
import { useI18n } from '../i18n/index.tsx';
import { Act } from '../ui/Act.tsx';
import { Badge, Card, Field, fmt, Input, Row, Select } from '../ui/kit.tsx';
import { List } from '../ui/List.tsx';
import { useTabs } from '../ui/useTabs.tsx';

interface Report { id: number; targetKind: string; questionId: number | null; textKey: string | null; jobId?: string | null; lang: string | null; reason: string; comment: string | null; status: string; createdAt: string }
interface Rule { id: number; pattern: string; kind: string; lang: string | null; severity: string; active: boolean }
interface Legal { id: number; kind: string; version: string; lang: string; jurisdiction: string; url: string; effectiveAt: string; retiredAt: string | null }

function Reports() {
  const { t } = useI18n();
  const [status, setStatus] = useState('new');
  return (
    <>
      <Field label={t('status')}>{(i) => <Select id={i} value={status} onChange={(e) => setStatus(e.target.value)}><option value="new">{t('ctNew')}</option><option value="reviewed">{t('ctReviewed')}</option><option value="fixed">{t('ctFixed')}</option><option value="dismissed">{t('ctDismissed')}</option></Select>}</Field>
      <List<Report> name="content.reports_list" base={{ status }} server pick={(r: { reports: Report[] }) => r.reports} rowKey={(r) => r.id}
        cols={[{ h: t('id'), c: (r) => `#${r.id}` }, { h: t('ctTarget'), c: (r) => r.questionId ? `${t('ctQuestion')} ${r.questionId}` : (r.textKey ?? r.jobId ?? r.targetKind) }, { h: t('lang'), c: (r) => r.lang ?? '—' }, { h: t('reason'), c: (r) => r.reason }, { h: t('ctComment'), c: (r) => r.comment ?? '—' }, { h: t('date'), c: (r) => fmt(r.createdAt) },
          { h: '', c: (r) => (r.status === 'new' || r.status === 'reviewed') && <Row>
            {r.status === 'new' && <Act name="content.report_status" input={{ id: r.id, status: 'reviewed' }} title={`#${r.id}`} variant="ghost">{t('ctMarkReviewed')}</Act>}
            <Act name="content.report_status" input={{ id: r.id, status: 'fixed' }} title={`#${r.id}`}>{t('ctMarkFixed')}</Act>
            <Act name="content.report_status" input={{ id: r.id, status: 'dismissed' }} title={`#${r.id}`} variant="ghost">{t('ctMarkDismissed')}</Act></Row> }]} />
    </>
  );
}
function Blocklist() {
  const { t } = useI18n();
  const [pattern, setPattern] = useState('');
  const [kind, setKind] = useState('word');
  const [lang, setLang] = useState('');
  const [sev, setSev] = useState('block');
  const ok = pattern.trim().length > 0 && (lang === '' || /^[a-z]{2,3}$/.test(lang));
  return (
    <>
      <Card title={t('create')}>
        <Row>
          <Field label={t('ctPattern')}>{(i) => <Input id={i} value={pattern} maxLength={200} onChange={(e) => setPattern(e.target.value)} />}</Field>
          <Field label={t('ctKind')}>{(i) => <Select id={i} value={kind} onChange={(e) => setKind(e.target.value)}><option>word</option><option>regex</option><option>url</option></Select>}</Field>
          <Field label={t('lang')}>{(i) => <Input id={i} value={lang} maxLength={3} onChange={(e) => setLang(e.target.value.toLowerCase())} />}</Field>
          <Field label={t('ctSeverity')}>{(i) => <Select id={i} value={sev} onChange={(e) => setSev(e.target.value)}><option value="block">{t('ctBlock')}</option><option value="review">{t('ctReview')}</option></Select>}</Field>
          <Act name="content.blocklist_add" input={{ pattern: pattern.trim(), kind, lang: lang || null, severity: sev }} title={t('ctBlocklist')} disabled={!ok}>{t('create')}</Act>
        </Row>
      </Card>
      <List<Rule> name="content.blocklist_list" pick={(r: { rules: Rule[] }) => r.rules} rowKey={(r) => r.id}
        cols={[{ h: t('ctPattern'), c: (r) => r.pattern }, { h: t('ctKind'), c: (r) => r.kind }, { h: t('lang'), c: (r) => r.lang ?? '*' }, { h: t('ctSeverity'), c: (r) => r.severity },
          { h: t('status'), c: (r) => <Badge tone={r.active ? 'ok' : 'muted'}>{r.active ? t('on') : t('off')}</Badge> },
          { h: '', c: (r) => <Act name="content.blocklist_toggle" input={{ id: r.id, active: !r.active }} title={t('ctToggle')} variant="ghost">{t('ctToggle')}</Act> }]} />
    </>
  );
}
function Legal_() {
  const { t } = useI18n();
  const [f, setF] = useState({ kind: 'terms', version: '', lang: 'uz', jurisdiction: '*', url: 'https://', effectiveAt: '' });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const ok = f.version.trim() !== '' && /^[a-z]{2,3}(_[a-z0-9]{2,8})?$/.test(f.lang) && /^(\*|[A-Z]{2})$/.test(f.jurisdiction) && f.url.startsWith('https://') && f.url.length > 9 && f.effectiveAt !== '';
  return (
    <>
      <Card title={t('ctPublish')}>
        <Row>
          <Field label={t('ctKind')}>{(i) => <Select id={i} value={f.kind} onChange={set('kind')}><option>terms</option><option>privacy</option><option>children</option></Select>}</Field>
          <Field label={t('ctVersion')}>{(i) => <Input id={i} value={f.version} onChange={set('version')} />}</Field>
          <Field label={t('lang')}>{(i) => <Input id={i} value={f.lang} onChange={set('lang')} />}</Field>
          <Field label={t('ctJurisdiction')}>{(i) => <Input id={i} value={f.jurisdiction} onChange={set('jurisdiction')} />}</Field>
          <Field label="URL">{(i) => <Input id={i} value={f.url} onChange={set('url')} />}</Field>
          <Field label={t('ctEffective')}>{(i) => <Input id={i} type="datetime-local" value={f.effectiveAt} onChange={set('effectiveAt')} />}</Field>
          <Act name="content.legal_publish" input={{ ...f, version: f.version.trim(), effectiveAt: f.effectiveAt ? new Date(f.effectiveAt).toISOString() : '' }} title={t('ctPublish')} variant="danger" disabled={!ok}>{t('ctPublish')}</Act>
        </Row>
      </Card>
      <List<Legal> name="content.legal_list" pick={(r: { documents: Legal[] }) => r.documents} rowKey={(r) => r.id}
        cols={[{ h: t('ctKind'), c: (r) => r.kind }, { h: t('ctVersion'), c: (r) => r.version }, { h: t('lang'), c: (r) => r.lang }, { h: t('ctJurisdiction'), c: (r) => r.jurisdiction }, { h: 'URL', c: (r) => r.url }, { h: t('ctEffective'), c: (r) => fmt(r.effectiveAt) }, { h: t('status'), c: (r) => r.retiredAt ? fmt(r.retiredAt) : <Badge tone="ok">{t('on')}</Badge> }]} />
    </>
  );
}
function Questions() {
  const { t } = useI18n();
  const [id, setId] = useState('');
  const n = Number(id);
  const ok = Number.isInteger(n) && n > 0;
  return (
    <Card title={t('ctQuestions')}>
      <p className="m-0 text-muted">{t('ctQuestionsNote')}</p>
      <Row>
        <Field label={t('ctQuestionId')}>{(i) => <Input id={i} inputMode="numeric" value={id} onChange={(e) => setId(e.target.value)} />}</Field>
        <Act name="content.question_hide" input={{ id: n }} title={t('ctHide')} disabled={!ok}>{t('ctHide')}</Act>
        <Act name="content.question_restore" input={{ id: n }} title={t('ctRestore')} variant="ghost" disabled={!ok}>{t('ctRestore')}</Act>
      </Row>
    </Card>
  );
}
export function Content() {
  const { t } = useI18n();
  const { value, bar } = useTabs([
    { id: 'reports', label: t('ctReports'), need: 'content.reports_list' }, { id: 'blocklist', label: t('ctBlocklist'), need: 'content.blocklist_list' },
    { id: 'legal', label: t('ctLegal'), need: 'content.legal_list' }, { id: 'questions', label: t('ctQuestions'), need: 'content.question_hide' },
  ], t('navContent'));
  return <>{bar}{value === 'reports' && <Reports />}{value === 'blocklist' && <Blocklist />}{value === 'legal' && <Legal_ />}{value === 'questions' && <Questions />}</>;
}
