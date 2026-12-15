import * as Radio from '@radix-ui/react-radio-group';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../api/index.ts';
import { unwrap } from '../api/client.ts';
import { ApiFailure } from '../api/errors.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Key } from '../i18n/translate.ts';
import { answer, back, clearDraft, loadDraft, next, QUESTION_COUNT, saveDraft, titleOk, toRequest, TOPICS, withQuestions, type Draft, type Topic } from '../flows/draft.ts';
import { haptic } from '../telegram/index.ts';
import { useBackButton } from '../telegram/useBackButton.ts';
import { Tree } from '../tree/Tree.tsx';
import { Button } from '../ui/Button.tsx';
import { Screen } from '../ui/Screen.tsx';
import { ErrorState, Skeleton } from '../ui/States.tsx';

const TOPIC_KEYS: Record<Topic, Key> = { friends: 'uiTopicFriends', sweetheart: 'uiTopicSweetheart', family: 'uiTopicFamily', colleagues: 'uiTopicColleagues', classmates: 'uiTopicClassmates', sport: 'uiTopicSport' };
const option = 'flex min-h-12 items-center justify-between rounded-(--radius-base) border border-line bg-surface px-4 text-left text-lg data-[state=checked]:border-accent data-[state=checked]:bg-surface-2';

/** Topic -> 10 questions (answers saved per step) -> preview with name -> POST /v1/trees. */
export function Create() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [resumed] = useState(() => { const d = loadDraft(); return d.questions.length > 0; });
  const [d, setD] = useState<Draft>(loadDraft);
  const update = (f: (x: Draft) => Draft) => setD((x) => f(x));
  useEffect(() => { saveDraft(d); }, [d]);
  useBackButton(() => { if (d.questions.length && d.index > 0) update(back); else navigate('/home', { replace: true }); });

  const load = useMutation({
    mutationFn: async (topic: Topic) => {
      const r = await unwrap(api.GET('/v1/questions', { params: { query: { topic, lang: lang === 'ru' || lang === 'en' ? lang : 'uz', limit: QUESTION_COUNT } } }));
      if (r.questions.length !== QUESTION_COUNT) throw new ApiFailure(503, 'NOT_CONFIGURED'); // the bank has too few questions for this topic yet
      return { topic, questions: r.questions };
    },
    onSuccess: ({ topic, questions }) => update((x) => withQuestions(x, topic, questions)),
  });
  const create = useMutation({
    mutationFn: (body: NonNullable<ReturnType<typeof toRequest>>) => unwrap(api.POST('/v1/trees', { body })),
    onSuccess: async () => { haptic.notify('success'); clearDraft(); await qc.invalidateQueries({ queryKey: ['trees', 'me'] }); navigate('/home', { replace: true }); },
  });

  if (load.isPending) return <Skeleton rows={4} />;
  if (load.error) return <ErrorState error={load.error} onRetry={() => load.reset()} />;

  if (d.questions.length === 0) {
    return (
      <Screen title={t('uiTopicTitle')} hint={t('uiCreateTitle')}>
        <div className="flex flex-col gap-2">{TOPICS.map((tp) => <Button key={tp} variant="ghost" onClick={() => load.mutate(tp)}>{t(TOPIC_KEYS[tp])}</Button>)}</div>
      </Screen>
    );
  }

  if (d.index >= QUESTION_COUNT) {
    const body = toRequest(d);
    if (create.error) return <ErrorState error={create.error} onRetry={() => create.reset()} />;
    return (
      <Screen title={t('uiPreviewTitle')} footer={<Button variant="accent" disabled={!body || create.isPending} onClick={() => body && create.mutate(body)}>{t('uiCreateSubmit')}</Button>}>
        <Tree ornaments={[]} />
        <div className="flex flex-col gap-1">
          <label htmlFor="tree-title">{t('uiTitleLabel')}</label>
          <input id="tree-title" value={d.title} maxLength={32} aria-invalid={d.title !== '' && !titleOk(d.title)} aria-describedby="title-hint" onChange={(e) => update((x) => ({ ...x, title: e.target.value }))} className="min-h-12 rounded-(--radius-base) border border-line bg-surface px-3 text-lg" />
          <span id="title-hint" className="text-sm text-muted">{t('uiTitleHint')}</span>
        </div>
        <Button variant="ghost" onClick={() => update(back)}>{t('uiBack')}</Button>
      </Screen>
    );
  }

  const q = d.questions[d.index]!;
  const picked = d.answers[d.index];
  return (
    <Screen title={t('uiQuestionOf', { n: d.index + 1, total: QUESTION_COUNT })} hint={d.index === 0 && resumed && d.answers.some((a) => a != null) ? t('uiResumed') : t('uiPickYours')}
      footer={<><Button disabled={picked == null} onClick={() => update(next)}>{t('uiNext')}</Button>{d.index > 0 && <Button variant="ghost" onClick={() => update(back)}>{t('uiBack')}</Button>}</>}>
      <div role="progressbar" aria-valuemin={0} aria-valuemax={QUESTION_COUNT} aria-valuenow={d.index + 1} aria-label={t('uiQuestionOf', { n: d.index + 1, total: QUESTION_COUNT })} className="h-2 overflow-hidden rounded-full bg-surface-2"><div className="h-full bg-accent transition-[width]" style={{ width: `${((d.index + 1) / QUESTION_COUNT) * 100}%` }} /></div>
      <h2 className="text-xl">{q.body}</h2>
      <Radio.Root key={d.index} value={picked == null ? '' : String(picked)} onValueChange={(v) => { haptic.select(); update((x) => answer(x, Number(v))); }} aria-label={q.body} className="flex flex-col gap-2">
        {q.options.map((o, i) => <Radio.Item key={i} value={String(i)} className={option}><span>{o}</span><Radio.Indicator aria-hidden className="text-accent">●</Radio.Indicator></Radio.Item>)}
      </Radio.Root>
    </Screen>
  );
}
