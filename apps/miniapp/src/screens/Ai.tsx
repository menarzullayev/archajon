import { useMutation, useQuery, useQueries } from '@tanstack/react-query';
import { POINT_COSTS } from '@archajon/shared/prices';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { unwrap } from '../api/client.ts';
import { jobQuery } from '../api/hooks.ts';
import { api } from '../api/index.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Key } from '../i18n/translate.ts';
import { rememberJob, savedJobs } from '../state/jobs.ts';
import { haptic } from '../telegram/index.ts';
import { ScenePine } from '../ui/art.tsx';
import { Nav } from '../ui/Nav.tsx';
import { Authed, Back, Q } from '../ui/Authed.tsx';
import { Button } from '../ui/Button.tsx';
import { Card } from '../ui/Card.tsx';
import { Chip } from '../ui/Chip.tsx';
import { Icon, type IconName } from '../ui/icons.tsx';
import { ChoiceRow, Field } from '../ui/Option.tsx';
import * as Radio from '@radix-ui/react-radio-group';
import { Screen } from '../ui/Screen.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { EmptyState, ErrorState } from '../ui/States.tsx';
import { errorView } from '../api/errors.ts';
import { useToast } from '../ui/Toast.tsx';

type Kind = 'poem' | 'ai_image' | 'ai_video' | 'greeting_video';
const KINDS: { kind: Kind; slug: string; label: Key; icon: IconName; cost: number }[] = [
  { kind: 'poem', slug: 'poem', label: 'uiAiPoem', icon: 'mail', cost: 0 }, // the API charges nothing for a poem (JOB_ITEM.poem = null)
  { kind: 'ai_image', slug: 'image', label: 'uiAiImage', icon: 'sparkles', cost: POINT_COSTS.ai_image },
  { kind: 'ai_video', slug: 'video', label: 'uiAiVideo', icon: 'story', cost: POINT_COSTS.ai_video },
  { kind: 'greeting_video', slug: 'greeting', label: 'uiAiGreeting', icon: 'star', cost: POINT_COSTS.video_greeting },
];
const STATE_KEY: Record<string, Key> = { queued: 'uiJobQueued', running: 'uiJobRunning', done: 'uiJobDone', failed: 'uiJobFailed' };
const WHO = [['friend', 'uiAiWhoFriend'], ['family', 'uiAiWhoFamily'], ['colleague', 'uiAiWhoColleague'], ['teacher', 'uiAiWhoTeacher']] as const;

const cost = (t: ReturnType<typeof useI18n>['t'], n: number) => (n === 0 ? t('uiAiFree') : t('uiAiCost', { n }));

/** Stitch 57: what can be made, with prices. */
export function AiHub() {
  const { t } = useI18n();
  const navigate = useNavigate();
  return (
    <Authed>
      <Back />
      <Screen title={t('uiAiTitle')} hint={t('uiAiHint')}>
        <ul className="m-0 flex flex-col gap-2 p-0">
          {KINDS.map((k) => (
            <li key={k.kind} className="list-none"><button type="button" onClick={() => navigate(`/ai/new/${k.slug}`)} className="press flex min-h-option w-full items-center gap-3 rounded-(--radius-base) bg-surface px-4 text-start"><span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface-2 text-accent-text"><Icon name={k.icon} /></span><span className="min-w-0 flex-1 truncate font-heading text-lg font-bold">{t(k.label)}</span><Chip tone="gold">{cost(t, k.cost)}</Chip></button></li>
          ))}
        </ul>
        <Button variant="ghost" icon="clock" onClick={() => navigate('/ai/history')}>{t('uiAiHistory')}</Button>
      </Screen>
      <Nav />
    </Authed>
  );
}

/** Stitch 58, 60, 61: the form for one kind (POST /v1/jobs). The idempotency key is made once per form, so a retry never charges twice. */
export function AiNew() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const k = KINDS.find((x) => x.slug === useParams().kind) ?? KINDS[0]!;
  const [prompt, setPrompt] = useState('');
  const [name, setName] = useState('');
  const [who, setWho] = useState<(typeof WHO)[number][0]>('friend');
  const [key] = useState(() => `job-${crypto.randomUUID()}`);
  const language = lang === 'ru' || lang === 'en' ? lang : 'uz';
  const body = (() => {
    if (k.kind === 'greeting_video') return name.trim() ? ({ kind: k.kind, params: { name: name.trim(), recipientKind: who, language }, idempotencyKey: key } as const) : null;
    if (!prompt.trim()) return null;
    if (k.kind === 'poem') return { kind: k.kind, params: { prompt: prompt.trim(), language }, idempotencyKey: key } as const;
    return { kind: k.kind, params: { prompt: prompt.trim() }, idempotencyKey: key } as const;
  })();
  const make = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/jobs', { body: body! })),
    onSuccess: (r) => { haptic.notify('success'); rememberJob(r.jobId); navigate(`/ai/job/${r.jobId}`, { replace: true }); },
  });
  if (make.error) return <ErrorState error={make.error} onRetry={() => make.reset()} />;
  return (
    <Authed>
      <Back to="/ai" />
      <Screen title={t(k.label)} hint={cost(t, k.cost)} footer={<Button variant="accent" icon="sparkles" disabled={!body || make.isPending} onClick={() => make.mutate()}>{t('uiAiMake')}</Button>}>
        {k.kind === 'greeting_video' ? (
          <>
            <Field id="ai-name" label={t('uiAiName')} value={name} maxLength={32} onChange={(e) => setName(e.target.value)} />
            <h2 className="text-h4">{t('uiAiWho')}</h2>
            <Radio.Root value={who} onValueChange={(v) => setWho(v as typeof who)} aria-label={t('uiAiWho')} className="flex flex-col gap-2">{WHO.map(([v, lk]) => <ChoiceRow key={v} value={v}>{t(lk)}</ChoiceRow>)}</Radio.Root>
          </>
        ) : (
          <>
            <label htmlFor="ai-prompt" className="font-semibold">{t('uiAiPrompt')}</label>
            <textarea id="ai-prompt" value={prompt} rows={6} maxLength={500} onChange={(e) => setPrompt(e.target.value)} className="w-full resize-none rounded-(--radius-base) border border-primary bg-surface p-4 text-lg outline-none focus-visible:border-accent" />
            <p className="m-0 text-sm text-muted">{t('uiAiPromptHint')}</p>
          </>
        )}
      </Screen>
    </Authed>
  );
}

const REPORT_REASONS = [['offensive', 'uiReportOffensive'], ['wrong_meaning', 'uiReportWrong'], ['typo', 'uiReportTypo'], ['other', 'uiReportOther']] as const;

/** Report the result of the person's own AI job (POST /v1/content-reports, kind job): a reason, an optional comment. The API answers 404 for a job that is not theirs. */
function ReportJob({ jobId }: { jobId: string }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<(typeof REPORT_REASONS)[number][0] | ''>('');
  const [comment, setComment] = useState('');
  const send = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/content-reports', { body: { targetKind: 'job', jobId, lang, reason: reason as (typeof REPORT_REASONS)[number][0], ...(comment.trim() ? { comment: comment.trim() } : {}) } })),
    onSuccess: () => { haptic.notify('success'); toast(t('uiReportSent'), 'success'); setOpen(false); setReason(''); setComment(''); },
    onError: () => haptic.notify('error'),
  });
  return (
    <>
      <Button variant="text" icon="alert" onClick={() => setOpen(true)}>{t('uiReport')}</Button>
      <Sheet open={open} onOpenChange={(o) => { setOpen(o); if (!o) send.reset(); }} title={t('uiReportTitle')}>
        <h3 className="m-0 text-h4">{t('uiReportReason')}</h3>
        <Radio.Root value={reason} onValueChange={(v) => setReason(v as typeof reason)} aria-label={t('uiReportReason')} className="flex flex-col gap-2">{REPORT_REASONS.map(([v, k]) => <ChoiceRow key={v} value={v}>{t(k)}</ChoiceRow>)}</Radio.Root>
        <Field id="report-comment" label={t('uiReportComment')} value={comment} maxLength={500} onChange={(e) => setComment(e.target.value)} />
        {send.error && <p role="alert" className="m-0 text-danger">{t(errorView(send.error).body)}</p>}
        <Button variant="accent" disabled={reason === ''} busy={send.isPending} onClick={() => { if (!send.isPending) send.mutate(); }}>{t('uiSend')}</Button>
      </Sheet>
    </>
  );
}

/** Stitch 59 + 62: one job, polled until it is done or failed; a failed one says the points came back. */
export function AiJob() {
  const { t } = useI18n();
  const id = useParams().id ?? '';
  const q = useQuery({ ...jobQuery(api, id) });
  return (
    <Authed>
      <Back to="/ai" />
      <Q q={q}>{(j) => (
        <Screen align="center" art={<ScenePine mood={j.state === 'failed' ? 'sleep' : 'night'} className="mt-2 w-48" />} title={j.state === 'done' ? t('uiAiDone') : j.state === 'failed' ? t('uiJobFailed') : t('uiJobRunning')}
          {...(j.state === 'done' ? {} : { hint: t(j.state === 'failed' ? (j.refunded ? 'uiAiFailed' : 'uiAiFailedNoRefund') : 'uiAiRunning') })}>
          {j.state === 'done' && j.text && <Card className="w-full whitespace-pre-wrap break-words text-start">{j.text}</Card>}
          {j.state === 'done' && !j.text && j.hasFile && <p className="m-0 text-muted">{t('uiAiFileSoon')}</p>}
          {j.state === 'done' && <ReportJob jobId={j.id} />}
        </Screen>
      )}</Q>
    </Authed>
  );
}

/** Stitch 63: jobs this device started (the API has no list route, API-GAPS.md #16). */
export function AiHistory() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const ids = savedJobs();
  const jobs = useQueries({ queries: ids.map((id) => ({ ...jobQuery(api, id), refetchInterval: false as const })) });
  return (
    <Authed>
      <Back to="/ai" />
      <Screen title={t('uiAiHistory')}>
        {ids.length === 0 ? <EmptyState text={t('uiAiHistoryEmpty')} /> : (
          <ul className="m-0 flex flex-col gap-2 p-0">
            {ids.map((id, i) => {
              const j = jobs[i]?.data;
              return <li key={id} className="list-none"><button type="button" onClick={() => navigate(`/ai/job/${id}`)} className="press flex min-h-row w-full items-center justify-between gap-3 rounded-(--radius-base) bg-surface px-4 text-start"><span className="min-w-0 truncate font-semibold">{j ? t(KINDS.find((k) => k.kind === j.kind)?.label ?? 'uiAiTitle') : '…'}</span><Chip>{j ? t(STATE_KEY[j.state] ?? 'uiJobRunning') : '…'}</Chip></button></li>;
            })}
          </ul>
        )}
      </Screen>
      <Nav />
    </Authed>
  );
}
