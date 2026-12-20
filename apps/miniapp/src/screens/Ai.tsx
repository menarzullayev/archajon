import '../styles/lazy.css';
import { Radio } from '../ui/Radio.tsx';
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { POINT_COSTS } from '@archajon/shared/prices';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { unwrap } from '../api/client.ts';
import { errorView } from '../api/errors.ts';
import { jobQuery, useBalance } from '../api/hooks.ts';
import { api } from '../api/index.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Key } from '../i18n/translate.ts';
import { rememberJob } from '../state/jobs.ts';
import { haptic } from '../telegram/index.ts';
import { ScenePine } from '../ui/art.tsx';
import { Authed, Back, Q } from '../ui/Authed.tsx';
import { Button } from '../ui/Button.tsx';
import { Card } from '../ui/Card.tsx';
import { Chip } from '../ui/Chip.tsx';
import { Icon, type IconName } from '../ui/icons.tsx';
import { ChoiceRow, Field } from '../ui/Option.tsx';
import { Screen } from '../ui/Screen.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { EmptyState, ErrorState, Skeleton } from '../ui/States.tsx';
import { useToast } from '../ui/Toast.tsx';
import { ChipGroup, IndeterminateBar, useElapsed } from './ai/parts.tsx';
import { fmtDate } from './letters/letters.ts';

type Kind = 'poem' | 'ai_image' | 'ai_video' | 'greeting_video';
type JobState = 'queued' | 'running' | 'done' | 'failed';
/** The job as GET /v1/jobs/{id} answers it. */
interface Job { id: string; kind: Kind; state: JobState; createdAt: string; finishedAt: string | null; text: string | null; hasFile: boolean; refunded: boolean }
type T = ReturnType<typeof useI18n>['t'];

const KINDS: { kind: Kind; slug: string; label: Key; desc: Key; icon: IconName; cost: number; placeholder?: Key }[] = [
  { kind: 'poem', slug: 'poem', label: 'uiAiPoem', desc: 'uiAiPoemDesc', icon: 'mail', cost: 0, placeholder: 'uiAiPlaceholderPoem' }, // the API charges nothing for a poem (JOB_ITEM.poem = null)
  { kind: 'ai_image', slug: 'image', label: 'uiAiImage', desc: 'uiAiImageDesc', icon: 'sparkles', cost: POINT_COSTS.ai_image, placeholder: 'uiAiPlaceholderImage' },
  { kind: 'ai_video', slug: 'video', label: 'uiAiVideo', desc: 'uiAiVideoDesc', icon: 'story', cost: POINT_COSTS.ai_video, placeholder: 'uiAiPlaceholderVideo' },
  { kind: 'greeting_video', slug: 'greeting', label: 'uiAiGreeting', desc: 'uiAiGreetingDesc', icon: 'star', cost: POINT_COSTS.video_greeting },
];
const STATE_KEY: Record<JobState, Key> = { queued: 'uiJobQueued', running: 'uiJobRunning', done: 'uiJobDone', failed: 'uiJobFailed' };
const WHO_KEY = { friend: 'uiAiWhoFriend', family: 'uiAiWhoFamily', colleague: 'uiAiWhoColleague', teacher: 'uiAiWhoTeacher' } as const;
const TONE_KEY = { warm: 'uiAiToneWarm', fun: 'uiAiToneFun', formal: 'uiAiToneFormal' } as const;
const STYLE_KEY = { festive: 'uiAiStyleFestive', cartoon: 'uiAiStyleCartoon', cinematic: 'uiAiStyleCinematic', magic: 'uiAiStyleMagic' } as const;
const FILTER_KEY = { all: 'uiAiFilterAll', poem: 'uiAiPoem', image: 'uiAiImage', video: 'uiAiVideo', greeting: 'uiAiGreeting' } as const;
const FILTER_KINDS: Record<keyof typeof FILTER_KEY, Kind[]> = { all: ['poem', 'ai_image', 'ai_video', 'greeting_video'], poem: ['poem'], image: ['ai_image'], video: ['ai_video'], greeting: ['greeting_video'] };
type Who = keyof typeof WHO_KEY;

/** Decision 94: which kinds the worker can serve now. Until the answer comes, nothing can be started. */
const availability = () => ({ queryKey: ['jobs', 'availability'] as const, queryFn: () => unwrap(api.GET('/v1/jobs/availability')), retry: false, staleTime: 30_000 });

const cost = (t: T, n: number) => (n === 0 ? t('uiAiFree') : t('uiAiCost', { n }));
const options = <M extends Record<string, Key>>(m: M, t: T) => Object.entries(m).map(([value, key]) => ({ value, label: t(key) }));
const kindOf = (k: Kind) => KINDS.find((x) => x.kind === k) ?? KINDS[0]!;

/** Each file's bytes come from GET /v1/jobs/{id}/file (the person's own finished job only). */
async function fetchFile(id: string): Promise<Blob> {
  return (await unwrap(api.GET('/v1/jobs/{id}/file', { params: { path: { id } }, parseAs: 'blob' }))) as unknown as Blob;
}
function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
const extOf = (b: Blob) => b.type.split('/')[1]?.split(';')[0] || 'bin';

/** The person's balance, shown under the AI titles (Stitch 57, 62). Rendered inside Authed. */
function BalanceChip({ name }: { name: string }) {
  const { t } = useI18n();
  const b = useBalance(true);
  if (!b.data) return null;
  return <Chip name={name} tone="gold" icon="star" className="self-end">{t('uiBalance', { n: b.data.balance })}</Chip>;
}

/** Stitch 57: what can be made, with a description and the price. */
export function AiHub() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const avail = useQuery(availability());
  return (
    <Authed>
      <Back />
      <Screen name="ai" title={t('uiAiTitle')} hint={t('uiAiHint')}>
        <BalanceChip name="ai.balance-chip" />
        <ul data-name="ai.kinds" className="m-0 flex flex-col gap-3 p-0">
          {KINDS.map((k) => {
            const on = avail.data?.kinds[k.kind] === true;
            const soon = avail.data !== undefined && !on;
            return (
            <li key={k.kind} className="list-none">
              <button type="button" data-name={`ai.kind-${k.slug}-button`} disabled={!on} onClick={() => navigate(`/ai/new/${k.slug}`)} className="press flex w-full flex-col gap-2 rounded-(--radius-base) bg-surface p-4 text-start disabled:opacity-60 disabled:active:scale-100">
                <span className="flex items-center gap-3">
                  <span aria-hidden data-name={`ai.kind-${k.slug}-icon`} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface-2 text-accent-text"><Icon name={k.icon} /></span>
                  <span data-name={`ai.kind-${k.slug}-title`} className="min-w-0 flex-1 truncate font-heading text-lg font-bold">{t(k.label)}</span>
                  {soon ? <Chip name={`ai.kind-${k.slug}-soon`}>{t('uiAiSoon')}</Chip> : <Chip name={`ai.kind-${k.slug}-cost`} tone="gold">{cost(t, k.cost)}</Chip>}
                </span>
                <span data-name={`ai.kind-${k.slug}-desc`} className="text-sm text-muted">{t(k.desc)}</span>
                {on && <span data-name={`ai.kind-${k.slug}-make`} className="self-end text-sm font-semibold text-accent-text">{t('uiAiMake')}</span>}
              </button>
            </li>
            );
          })}
        </ul>
        <Button name="ai.history-button" variant="ghost" icon="clock" onClick={() => navigate('/ai/history')}>{t('uiAiHistory')}</Button>
      </Screen>
    </Authed>
  );
}

/** Stitch 58, 60, 61: the form for one kind (POST /v1/jobs). The idempotency key is made once per form, so a retry never charges twice. Chips (who, tone, style) are added to the prompt text only when picked. */
export function AiNew() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const k = KINDS.find((x) => x.slug === useParams().kind) ?? KINDS[0]!;
  const [prompt, setPrompt] = useState('');
  const [name, setName] = useState('');
  const [who, setWho] = useState<Who>('friend');
  const [pickWho, setPickWho] = useState<Who>('friend');
  const [tone, setTone] = useState<keyof typeof TONE_KEY>('warm');
  const [style, setStyle] = useState<'' | keyof typeof STYLE_KEY>('');
  const [key] = useState(() => `job-${crypto.randomUUID()}`);
  const language = lang === 'ru' || lang === 'en' ? lang : 'uz';
  const tags = [
    k.kind === 'poem' && pickWho ? `${t('uiAiWho')}: ${t(WHO_KEY[pickWho])}` : '',
    k.kind === 'poem' && tone ? `${t('uiAiTone')}: ${t(TONE_KEY[tone])}` : '',
    k.kind === 'ai_video' && style ? `${t('uiAiStyle')}: ${t(STYLE_KEY[style])}` : '',
  ].filter(Boolean);
  const suffix = tags.length ? `\n(${tags.join(', ')})` : '';
  const text = prompt.trim() + suffix;
  const body = (() => {
    if (k.kind === 'greeting_video') return name.trim() ? ({ kind: k.kind, params: { name: name.trim(), recipientKind: who, language }, idempotencyKey: key } as const) : null;
    if (!prompt.trim() || text.length > 500) return null;
    if (k.kind === 'poem') return { kind: k.kind, params: { prompt: text, language }, idempotencyKey: key } as const;
    return { kind: k.kind, params: { prompt: text }, idempotencyKey: key } as const;
  })();
  const make = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/jobs', { body: body! })),
    onSuccess: (r) => { haptic.notify('success'); rememberJob(r.jobId); navigate(`/ai/job/${r.jobId}`, { replace: true }); },
  });
  const avail = useQuery(availability());
  const open = avail.data?.kinds[k.kind] === true;
  if (make.error) return <ErrorState error={make.error} onRetry={() => make.reset()} />;
  return (
    <Authed>
      <Back to="/ai" />
      <Screen name="ai-new" title={t(k.label)} hint={open ? cost(t, k.cost) : t('uiAiSoon')} footer={<Button name="ai-new.make-button" variant="accent" icon="sparkles" disabled={!open || !body || make.isPending} onClick={() => make.mutate()}>{t('uiAiMake')}</Button>}>
        {k.kind === 'greeting_video' ? (
          <>
            <Field name="ai-new.name-input" id="ai-name" label={t('uiAiName')} value={name} maxLength={32} onChange={(e) => setName(e.target.value)} />
            <ChipGroup name="ai-new.who" label={t('uiAiWho')} options={options(WHO_KEY, t)} value={who} onChange={(v) => setWho(v as Who)} optional={false} />
          </>
        ) : (
          <>
            <label htmlFor="ai-prompt" data-name="ai-new.prompt-label" className="font-semibold">{t('uiAiPrompt')}</label>
            <textarea id="ai-prompt" data-name="ai-new.prompt-input" placeholder={k.placeholder ? t(k.placeholder) : undefined} value={prompt} rows={6} maxLength={500 - suffix.length} onChange={(e) => setPrompt(e.target.value)} className="w-full resize-none rounded-(--radius-base) border border-primary bg-surface p-4 text-lg outline-none focus-visible:border-accent" />
            <p data-name="ai-new.prompt-hint" className="m-0 text-sm text-muted">{t('uiAiPromptHint')}</p>
            {k.kind === 'poem' && (
              <>
                <ChipGroup name="ai-new.pick-who" label={t('uiAiWho')} options={options(WHO_KEY, t)} value={pickWho} onChange={(v) => setPickWho(v as Who)} optional={false} />
                <ChipGroup name="ai-new.tone" label={t('uiAiTone')} options={options(TONE_KEY, t)} value={tone} onChange={(v) => setTone(v as typeof tone)} optional={false} />
              </>
            )}
            {k.kind === 'ai_video' && <ChipGroup name="ai-new.style" label={t('uiAiStyle')} options={options(STYLE_KEY, t)} value={style} onChange={(v) => setStyle(v as typeof style)} />}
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
      <Button name="ai-job.report-button" variant="text" icon="alert" onClick={() => setOpen(true)}>{t('uiReport')}</Button>
      <Sheet name="ai-job.report-sheet" open={open} onOpenChange={(o) => { setOpen(o); if (!o) send.reset(); }} title={t('uiReportTitle')}>
        <h3 data-name="ai-job.report-reason-title" className="m-0 text-h4">{t('uiReportReason')}</h3>
        <Radio.Root data-name="ai-job.report-reasons" value={reason} onValueChange={(v) => setReason(v as typeof reason)} aria-label={t('uiReportReason')} className="flex flex-col gap-2">{REPORT_REASONS.map(([v, k]) => <ChoiceRow key={v} name={`ai-job.report-reason-${v}`} value={v}>{t(k)}</ChoiceRow>)}</Radio.Root>
        <Field name="ai-job.report-comment-input" id="report-comment" label={t('uiReportComment')} value={comment} maxLength={500} onChange={(e) => setComment(e.target.value)} />
        {send.error && <p role="alert" data-name="ai-job.report-error" className="m-0 text-danger">{t(errorView(send.error).body)}</p>}
        <Button name="ai-job.report-send-button" variant="accent" disabled={reason === ''} busy={send.isPending} onClick={() => { if (!send.isPending) send.mutate(); }}>{t('uiSend')}</Button>
      </Sheet>
    </>
  );
}

/** Stitch 59 + 62: one job, polled until it is done or failed. Running: a bar and the real elapsed time. Done: the result with Share and Save. Failed: the refund, and Retry / Back. */
export function AiJob() {
  const id = useParams().id ?? '';
  const q = useQuery({ ...jobQuery(api, id) });
  return (
    <Authed>
      <Back to="/ai" />
      <Q q={q}>{(j) => <JobView job={j as Job} />}</Q>
    </Authed>
  );
}

function JobView({ job: j }: { job: Job }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const kind = kindOf(j.kind);
  const active = j.state === 'queued' || j.state === 'running';
  const elapsed = useElapsed(j.createdAt, active);
  const isVideo = j.kind === 'ai_video' || j.kind === 'greeting_video';
  const file = useQuery({ queryKey: ['jobs', j.id, 'file'] as const, queryFn: () => fetchFile(j.id), enabled: j.state === 'done' && j.hasFile && !j.text, retry: false, staleTime: Infinity });
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!file.data) return;
    const u = URL.createObjectURL(file.data);
    setSrc(u);
    return () => { URL.revokeObjectURL(u); setSrc(null); };
  }, [file.data]);

  const blob = async (): Promise<Blob> => file.data ?? fetchFile(j.id);
  const download = async () => {
    try {
      if (j.text) return saveBlob(new Blob([j.text], { type: 'text/plain' }), `archajon-${j.id}.txt`);
      const b = await blob();
      saveBlob(b, `archajon-${j.id}.${extOf(b)}`);
    } catch { haptic.notify('error'); toast(t('uiAiDownloadFail'), 'error'); }
  };
  const share = async () => {
    try {
      if (j.text && navigator.share) return await navigator.share({ text: j.text });
      if (j.text) { await navigator.clipboard.writeText(j.text); return toast(t('uiCopied')); }
      const b = await blob();
      const f = new File([b], `archajon-${j.id}.${extOf(b)}`, { type: b.type });
      if (navigator.canShare?.({ files: [f] })) return await navigator.share({ files: [f] });
      saveBlob(b, f.name);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) toast(t('uiAiDownloadFail'), 'error');
    }
  };

  if (active) {
    return (
      <Screen name="ai-job-running" align="center" art={<ScenePine name="ai-job-running.art" mood="night" className="mt-2 w-48" />} title={t('uiAiCreating')} hint={t('uiAiRunning')}>
        <div className="w-full"><IndeterminateBar name="ai-job-running.bar" label={t('uiAiCreating')} /></div>
        <p aria-live="polite" data-name="ai-job-running.elapsed" className="m-0 text-sm text-muted">{t('uiAiElapsed', { n: elapsed })}</p>
      </Screen>
    );
  }
  if (j.state === 'done') {
    return (
      <Screen name="ai-job-done" align="center" title={t('uiAiDone')}>
        {j.text && <Card name="ai-job-done.text" className="w-full whitespace-pre-wrap break-words text-start">{j.text}</Card>}
        {src && !j.text && (isVideo
          ? <video src={src} controls playsInline data-name="ai-job-done.video" aria-label={t(kind.label)} className="w-full rounded-(--radius-base)" />
          : <img src={src} alt={t(kind.label)} data-name="ai-job-done.image" className="w-full rounded-(--radius-base)" />)}
        {(j.text || j.hasFile) && (
          <div className="grid w-full grid-cols-2 gap-2">
            <Button name="ai-job-done.share-button" variant="ghost" icon="share" onClick={() => void share()}>{t('uiAiShare')}</Button>
            <Button name="ai-job-done.download-button" variant="accent" onClick={() => void download()}>{t(j.text ? 'uiSave' : 'uiAiDownload')}</Button>
          </div>
        )}
        <ReportJob jobId={j.id} />
      </Screen>
    );
  }
  return (
    <Screen name="ai-job-failed" align="center" art={<ScenePine name="ai-job-failed.art" mood="sleep" className="mt-2 w-48" />} title={t('uiJobFailed')} hint={t(j.refunded ? 'uiAiFailed' : 'uiAiFailedNoRefund')}>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {j.refunded && kind.cost > 0 && <Chip name="ai-job-failed.refund-chip" tone="gold" icon="star">{`+${t('uiBalance', { n: kind.cost })}`}</Chip>}
        <BalanceChip name="ai-job-failed.balance-chip" />
      </div>
      <div className="grid w-full gap-2">
        <Button name="ai-job-failed.retry-button" variant="accent" onClick={() => navigate(`/ai/new/${kind.slug}`)}>{t('uiRetry')}</Button>
        <Button name="ai-job-failed.back-button" variant="ghost" onClick={() => navigate('/ai')}>{t('uiBack')}</Button>
      </div>
    </Screen>
  );
}

/** Stitch 63: the person's own jobs from GET /v1/jobs (newest first), filtered by kind. */
export function AiHistory() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<keyof typeof FILTER_KEY>('all');
  const list = useInfiniteQuery({
    queryKey: ['jobs', 'list'] as const,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/jobs', { params: { query: { limit: 20, ...(pageParam ? { cursor: pageParam } : {}) } } })),
    initialPageParam: '',
    getNextPageParam: (p) => p.nextCursor ?? undefined,
    retry: false,
  });
  const jobs = (list.data?.pages.flatMap((p) => p.jobs) ?? []).filter((j) => FILTER_KINDS[filter].includes(j.kind));
  return (
    <Authed>
      <Back to="/ai" />
      <Screen name="ai-history" title={t('uiAiHistory')}>
        <ChipGroup name="ai-history.filter" options={options(FILTER_KEY, t)} value={filter} optional={false} onChange={(v) => setFilter(v as typeof filter)} />
        {list.isPending ? <Skeleton rows={3} /> : list.error ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : jobs.length === 0 ? <EmptyState name="ai-history.empty" text={t('uiAiHistoryEmpty')}><Button name="ai-history.poem-button" variant="accent" onClick={() => navigate('/ai/new/poem')}>{t('uiAiPoemCreate')}</Button></EmptyState> : (
          <ul data-name="ai-history.list" className="m-0 flex flex-col gap-2 p-0">
            {jobs.map((j) => {
              const k = kindOf(j.kind);
              return (
                <li key={j.id} className="list-none">
                  <button type="button" data-name="ai-history.job-button" onClick={() => navigate(`/ai/job/${j.id}`)} className="press flex min-h-row w-full items-center gap-3 rounded-(--radius-base) bg-surface px-4 text-start">
                    <span aria-hidden data-name="ai-history.job-icon" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-2 text-accent-text"><Icon name={k.icon} /></span>
                    <span className="min-w-0 flex-1">
                      <span data-name="ai-history.job-title" className="block truncate font-semibold">{t(k.label)}</span>
                      <span data-name="ai-history.job-date" className="block text-sm text-muted">{fmtDate(lang, j.createdAt)}</span>
                    </span>
                    <Chip name="ai-history.job-state">{t(STATE_KEY[j.state])}</Chip>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {list.hasNextPage && <Button name="ai-history.load-more-button" variant="ghost" busy={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{t('uiAiLoadMore')}</Button>}
      </Screen>
    </Authed>
  );
}
