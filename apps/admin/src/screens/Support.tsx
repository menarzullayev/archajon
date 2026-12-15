import { useState } from 'react';
import { useI18n } from '../i18n/index.tsx';
import { Act } from '../ui/Act.tsx';
import { Button, Card, Field, fmt, Row, Select, Textarea, Input, Badge } from '../ui/kit.tsx';
import { List } from '../ui/List.tsx';

interface Ticket { id: number; userId: number; topic: string; status: string; chargeId: string | null; messages: number; updatedAt: string }
interface Thread extends Ticket { thread: { author: 'user' | 'staff'; at: string; body: string }[] }

function Detail({ id }: { id: number }) {
  const { t } = useI18n();
  const [th, setTh] = useState<Thread | null>(null);
  const [text, setText] = useState('');
  const [charge, setCharge] = useState('');
  const tpl = [t('spTpl1'), t('spTpl2'), t('spTpl3')];
  return (
    <Card title={`#${id}`}>
      {!th && <Row><Act name="support.ticket_show" input={{ ticketId: id }} title={t('spShow')} onDone={(r) => setTh(r as Thread)}>{t('spShow')}</Act></Row>}
      {th && (
        <>
          <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={t('spMessages')}>
            {th.thread.map((m, i) => <li key={i} className={`rounded-(--radius-base) p-3 ${m.author === 'staff' ? 'bg-primary text-primary-ink' : 'bg-surface-2'}`}><div className="text-sm opacity-80">{m.author === 'staff' ? t('spStaff') : t('spUser')} · {fmt(m.at)}</div>{m.body}</li>)}
          </ul>
          <div className="flex flex-wrap gap-2" aria-label={t('spTemplates')}>{tpl.map((x, i) => <Button key={i} variant="ghost" onClick={() => setText(x)}>{x.slice(0, 24)}…</Button>)}</div>
          <Field label={t('spText')}>{(i) => <Textarea id={i} value={text} maxLength={1500} onChange={(e) => setText(e.target.value)} />}</Field>
          <Row>
            <Act name="support.reply" input={{ ticketId: id, text: text.trim() }} title={t('spReply')} disabled={text.trim() === ''} onDone={() => setText('')}>{t('spReply')}</Act>
            <Field label={t('fnCharge')}>{(i) => <Input id={i} value={charge} onChange={(e) => setCharge(e.target.value)} />}</Field>
            <Act name="support.link_charge" input={{ ticketId: id, chargeId: charge.trim() }} title={t('spLink')} variant="ghost" disabled={charge.trim() === ''}>{t('spLink')}</Act>
            <Act name="support.close" input={{ ticketId: id }} title={t('spClose')} variant="ghost">{t('spClose')}</Act>
          </Row>
        </>
      )}
    </Card>
  );
}
export function Support() {
  const { t } = useI18n();
  const [status, setStatus] = useState('open');
  const [sel, setSel] = useState<number | null>(null);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="flex flex-col gap-3">
        <Field label={t('status')}>{(i) => <Select id={i} value={status} onChange={(e) => { setStatus(e.target.value); setSel(null); }}><option value="open">{t('spOpen')}</option><option value="answered">{t('spAnswered')}</option><option value="closed">{t('spClosed')}</option></Select>}</Field>
        <List<Ticket> name="support.tickets_list" base={{ status }} pick={(r: { tickets: Ticket[] }) => r.tickets} rowKey={(r) => r.id}
          cols={[{ h: t('id'), c: (r) => <Button variant="ghost" onClick={() => setSel(r.id)}>#{r.id}</Button> }, { h: t('spTopic'), c: (r) => r.topic }, { h: t('user'), c: (r) => r.userId }, { h: t('spMessages'), c: (r) => r.messages }, { h: t('date'), c: (r) => fmt(r.updatedAt) }, { h: t('status'), c: (r) => <Badge>{r.status}</Badge> }]} />
      </div>
      <div>{sel !== null ? <Detail key={sel} id={sel} /> : <p className="m-0 text-muted">{t('spPick')}</p>}</div>
    </div>
  );
}
