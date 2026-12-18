import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../api/index.ts';
import { unwrap } from '../api/client.ts';
import { ApiFailure } from '../api/errors.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Key } from '../i18n/translate.ts';
import { answer, back, clearDraft, loadDraft, next, QUESTION_COUNT, saveDraft, titleOk, toRequest, TOPICS, withOwn, withQuestions, type Draft, type Topic } from '../flows/draft.ts';
import { haptic } from '../telegram/index.ts';
import { useBackButton } from '../telegram/useBackButton.ts';
import { Button } from '../ui/Button.tsx';
import { Icon } from '../ui/icons.tsx';
import { Field } from '../ui/Option.tsx';
import { Question } from '../ui/Question.tsx';
import { Screen } from '../ui/Screen.tsx';
import { ErrorState, Skeleton } from '../ui/States.tsx';
import { OwnQuestion } from './OwnQuestion.tsx';

const TOPIC_KEYS: Record<Topic, Key> = { friends: 'uiTopicFriends', sweetheart: 'uiTopicSweetheart', family: 'uiTopicFamily', colleagues: 'uiTopicColleagues', classmates: 'uiTopicClassmates', sport: 'uiTopicSport' };

/** Topic -> 10 questions (answers saved per step) -> preview with name -> POST /v1/trees. */
export function Create() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [resumed] = useState(() => { const d = loadDraft(); return d.questions.length > 0; });
  const [d, setD] = useState<Draft>(loadDraft);
  const [own, setOwn] = useState(false);
  const update = (f: (x: Draft) => Draft) => setD((x) => f(x));
  useEffect(() => { saveDraft(d); }, [d]);
  useBackButton(() => { if (own) setOwn(false); else if (d.questions.length && d.index > 0) update(back); else navigate('/home', { replace: true }); });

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
        <div className="grid grid-cols-2 gap-2.5">{TOPICS.map((tp) => <Button key={tp} variant="ghost" className="!min-h-option !text-lg" onClick={() => load.mutate(tp)}>{t(TOPIC_KEYS[tp])}</Button>)}</div>
      </Screen>
    );
  }

  if (own && d.index < QUESTION_COUNT) {
    return <OwnQuestion onBack={() => setOwn(false)} onUse={(q) => { update((x) => withOwn(x, q)); setOwn(false); }} />;
  }

  if (d.index >= QUESTION_COUNT) {
    const body = toRequest(d);
    if (create.error) return <ErrorState error={create.error} onRetry={() => create.reset()} />;
    return (
      <Screen title={t('uiCreateNameTitle')} action={{ label: t('uiCreateSubmit'), disabled: !body || create.isPending, busy: create.isPending, onClick: () => { if (body) create.mutate(body); } }} footer={<><Button variant="accent" disabled={!body || create.isPending} onClick={() => body && create.mutate(body)}>{t('uiCreateSubmit')}</Button><Button variant="text" onClick={() => update(back)}>{t('uiBack')}</Button></>}>
        <div className="flex w-full flex-col gap-6 text-start">
          <Field id="tree-title" label={t('uiTitleLabel')} hint={t('uiTitleHint')} counter={`${[...d.title].length}/32`} value={d.title} maxLength={32} aria-invalid={d.title !== '' && !titleOk(d.title)} onChange={(e) => update((x) => ({ ...x, title: e.target.value }))} />
          <section className="flex flex-col gap-3">
            <h2 className="m-0 font-heading text-h4 font-bold">{t('uiDesignTitle')}</h2>
            {/* The design catalogue has no API yet (API gap #17): only the design every tree gets is shown, nothing is priced or locked. */}
            <div className="grid grid-cols-3 gap-2.5">
              <button type="button" aria-pressed="true" className="flex min-h-32 flex-col items-center justify-between gap-2 rounded-(--radius-base) border-2 border-accent bg-surface-2 p-2.5 text-center">
                <Icon name="tree" size={48} className="flex-1 text-accent" />
                <span className="text-sm font-semibold">{t('uiDesignClassic')}</span>
              </button>
            </div>
          </section>
        </div>
      </Screen>
    );
  }

  const q = d.questions[d.index]!;
  const picked = d.answers[d.index];
  return (
    <Screen step title={t('uiQuestionOf', { n: d.index + 1, total: QUESTION_COUNT })} action={{ label: t('uiNext'), disabled: picked == null, onClick: () => update(next) }} secondary={{ label: t('uiOwnQuestion'), onClick: () => setOwn(true) }} hint={d.index === 0 && resumed && d.answers.some((a) => a != null) ? t('uiResumed') : t('uiPickYours')}
      footer={<><Button variant="accent" disabled={picked == null} onClick={() => update(next)}>{t('uiNext')}</Button><div className="flex gap-2"><Button variant="text" icon="sparkles" className="!min-h-11 !w-auto flex-1" onClick={() => setOwn(true)}>{t('uiOwnQuestion')}</Button>{d.index > 0 && <Button variant="text" className="!min-h-11 !w-auto flex-1" onClick={() => update(back)}>{t('uiBack')}</Button>}</div></>}>
      <Question n={d.index + 1} total={QUESTION_COUNT} label={t('uiQuestionOf', { n: d.index + 1, total: QUESTION_COUNT })} chip={d.topic ? t(TOPIC_KEYS[d.topic]) : undefined} body={q.body} options={q.options} value={picked} onPick={(i) => update((x) => answer(x, i))} />
    </Screen>
  );
}
