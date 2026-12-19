import '../styles/lazy.css';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { unwrap } from '../api/client.ts';
import { ApiFailure } from '../api/errors.ts';
import { useDaily, useGate, useMe, useQuiz, useTree } from '../api/hooks.ts';
import { api } from '../api/index.ts';
import { useBoot } from '../boot.tsx';
import { guessBody, parseTreeParam } from '../flows/guess.ts';
import { useI18n } from '../i18n/index.tsx';
import { haptic } from '../telegram/index.ts';
import { Tree } from '../tree/Tree.tsx';
import { Confetti, ScenePine, TrophyArt } from '../ui/art.tsx';
import { Chip } from '../ui/Chip.tsx';
import { GateSheet } from '../ui/GateSheet.tsx';
import { asLevel, LEVEL_KEYS } from '../flows/levels.ts';
import { GiftSheet, ReportSheet, ReviewList } from './GuessExtras.tsx';
import { GuessIntroPanel, GuessOfferCard } from './GuessIntro.tsx';
import { Button } from '../ui/Button.tsx';
import { CheckRow, Field } from '../ui/Option.tsx';
import { Question } from '../ui/Question.tsx';
import { Screen } from '../ui/Screen.tsx';
import { ShareSheet } from '../ui/ShareSheetLazy.tsx';
import { BootError, ErrorState, Skeleton } from '../ui/States.tsx';

/** A friend's deep link: greeting -> 10 questions -> name (or hidden) -> bauble hung, score shown. */
export function Guess() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { boot, retry } = useBoot();
  const id = parseTreeParam(`tree_${useParams().id ?? ''}`);
  const ready = boot.status === 'ready' && id !== null;
  const tree = useTree(id ?? '', ready);
  const quiz = useQuiz(id ?? '', ready);
  const me = useMe(ready);
  const [step, setStep] = useState(-1); // -1 greeting, 0-9 questions, 10 name
  const [answers, setAnswers] = useState<(number | null)[]>(Array(10).fill(null));
  const [name, setName] = useState<string | null>(null);
  const [hide, setHide] = useState(false);
  const [gift, setGift] = useState(false);
  const [report, setReport] = useState(false);
  const [askGate, setAskGate] = useState(false);   // onboarding v2: the terms and age are asked when the first answer is sent, not before the questions
  const gate = useGate(ready);
  const submit = useMutation({
    mutationFn: (body: NonNullable<ReturnType<typeof guessBody>>) => unwrap(api.POST('/v1/trees/{id}/guess', { params: { path: { id: id! } }, body })),
    onSuccess: async () => { haptic.notify('success'); await Promise.all([qc.invalidateQueries({ queryKey: ['trees', id] }), qc.invalidateQueries({ queryKey: ['daily'] })]); },
    onError: (e) => { if (e instanceof ApiFailure && (e.code === 'CONSENT_REQUIRED' || e.code === 'AGE_REQUIRED')) setAskGate(true); },
  });
  const gateRefused = submit.error instanceof ApiFailure && (submit.error.code === 'CONSENT_REQUIRED' || submit.error.code === 'AGE_REQUIRED');

  const daily = useDaily(ready && gate.open === true);   // real streak (gift.streak) and tasks; API-GAPS #12, #14

  if (boot.status === 'pending' || (ready && (tree.isPending || quiz.isPending))) return <Skeleton rows={4} />;
  if (boot.status !== 'ready') return <BootError boot={boot} retry={retry} />;
  if (id === null) return <ErrorState error={new ApiFailure(404, 'NOT_FOUND')} />;
  const missing = [tree.error, quiz.error].some((e) => e instanceof ApiFailure && e.code === 'NOT_FOUND');
  if (missing) return <Screen align="center" art={<ScenePine mood="sleep" className="mt-4 w-56" />} title={t('uiTreeNotFound')} hint={t('uiTreeNotFoundBody')} footer={<Button variant="accent" onClick={() => navigate('/home', { replace: true })}>{t('uiMakeMine')}</Button>} />;
  const closed = [tree.error, quiz.error].some((e) => e instanceof ApiFailure && e.code === 'TREE_CLOSED');
  if (closed) return <Screen align="center" art={<ScenePine mood="sleep" className="mt-4 w-56" />} title={t('uiGuessClosed')} hint={t('uiGuessClosedBody')} footer={<Button variant="accent" onClick={() => navigate('/home', { replace: true })}>{t('uiMakeMine')}</Button>} />;
  if (submit.isPending) return <Screen align="center" art={<ScenePine className="mt-4 w-56" />} title={t('uiCalculating')} hint={t('uiCalcHint')}><Skeleton rows={1} /></Screen>;
  const err = tree.error ?? quiz.error ?? (gateRefused ? null : submit.error);
  if (err) return <ErrorState error={err} onRetry={tree.error || quiz.error ? () => { void tree.refetch(); void quiz.refetch(); } : () => submit.reset()} />;
  const data = tree.data!, qz = quiz.data!;
  const owner = data.ownerName;
  const mine = <Button variant="text" onClick={() => navigate('/home', { replace: true })}>{t('uiMakeMine')}</Button>;

  if (submit.data) {
    return (
      <Screen align="center" title={t('uiGuessResult', { score: submit.data.score })} hint={t('uiGuessHung')} footer={mine}
        art={<div className="relative flex w-full flex-col items-center gap-2 pt-2"><Confetti /><TrophyArt className="h-28 w-28" /><p aria-hidden className="m-0 font-heading text-display font-bold leading-none text-ink">{submit.data.score}/10</p></div>}>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Chip icon="trophy" tone="gold">{t('uiLevelNow', { level: t(LEVEL_KEYS[asLevel(submit.data.level)]) })}</Chip>
          {daily.data && daily.data.gift.streak > 0 && <Chip icon="bolt" tone="gold">{t('uiDailyStreak', { n: daily.data.gift.streak })}</Chip>}
        </div>
        {daily.data && <button type="button" onClick={() => navigate('/tasks')} data-testid="result-tasks" className="press min-h-12 rounded-full bg-surface-2 px-4 text-sm font-semibold">{t('uiResultTasks', { done: daily.data.tasks.filter((x) => x.state !== 'open').length, total: daily.data.tasks.length })}</button>}
        <Tree ornaments={tree.data!.ornaments} />
        <ReviewList questions={[...qz.questions].sort((a, b) => a.position - b.position)} answers={answers} correct={submit.data.correctAnswers} />
        <GuessOfferCard onMake={() => navigate('/home', { replace: true })} />
        <div className="flex w-full flex-col gap-2">
          <Button variant="primary" icon="mail" onClick={() => navigate(`/letter/new/${id}`)}>{t('uiWriteWish')}</Button>
          <Button variant="ghost" icon="star" onClick={() => setGift(true)}>{t('uiGiftTitle')}</Button>
          <Button variant="text" onClick={() => setReport(true)}>{t('uiReport')}</Button>
        </div>
        <div className="w-full text-start"><ShareSheet treeId={id} ownerName={owner} /></div>
        <GiftSheet treeId={id} open={gift} onOpenChange={setGift} />
        <ReportSheet treeId={id} open={report} onOpenChange={setReport} />
      </Screen>
    );
  }
  if (qz.alreadyGuessed) return <Screen align="center" title={t('uiGuessGreeting', { name: owner })} hint={t('uiGuessAlready')} footer={mine} art={<Tree ornaments={data.ornaments} />} />;
  if (step < 0) {
    return (
      <Screen align="center" title={t('uiGuessGreeting', { name: owner })} hint={t('uiGuessIntro', { name: owner })} footer={<Button variant="accent" trailing="arrowRight" onClick={() => setStep(0)}>{t('uiGuessStart')}</Button>} art={<Tree ornaments={data.ornaments} />}>
        <GuessIntroPanel owner={owner} guessCount={data.guessCount} ornaments={data.ornaments} />
      </Screen>
    );
  }
  const questions = [...qz.questions].sort((a, b) => a.position - b.position);
  if (step < questions.length) {
    const q = questions[step]!, picked = answers[step];
    return (
      <Screen step title={t('uiQuestionOf', { n: step + 1, total: questions.length })} action={{ label: t('uiNext'), disabled: picked == null, onClick: () => setStep(step + 1) }} footer={<><Button variant="accent" disabled={picked == null} onClick={() => setStep(step + 1)}>{t('uiNext')}</Button>{step > 0 && <Button variant="text" onClick={() => setStep(step - 1)}>{t('uiBack')}</Button>}</>}>
        {daily.data && daily.data.gift.streak > 0 && <div className="flex justify-center"><Chip icon="bolt" tone="gold">{t('uiDailyStreak', { n: daily.data.gift.streak })}</Chip></div>}
        <Question n={step + 1} total={questions.length} label={t('uiQuestionOf', { n: step + 1, total: questions.length })} chip={owner} body={q.body} options={q.options} value={picked} onPick={(i) => setAnswers(answers.map((a, k) => (k === step ? i : a)))} />
      </Screen>
    );
  }
  const shown = name ?? me.data?.firstName ?? '';
  const body = guessBody(answers, shown, hide, t('uiAnonymous'));
  return (
    <>
      <Screen title={t('uiYourName')} action={{ label: t('uiHang'), disabled: !body || submit.isPending, busy: submit.isPending, onClick: () => { if (body) submit.mutate(body); } }} footer={<><Button variant="accent" icon="sparkles" disabled={!body || submit.isPending} onClick={() => body && submit.mutate(body)}>{t('uiHang')}</Button><Button variant="text" onClick={() => setStep(step - 1)}>{t('uiBack')}</Button></>}>
        <Field id="guess-name" label={t('uiYourName')} value={hide ? t('uiAnonymous') : shown} disabled={hide} maxLength={32} onChange={(e) => setName(e.target.value)} />
        <CheckRow id="hide-name" checked={hide} onChange={setHide}>{t('uiHideName')}</CheckRow>
      </Screen>
      <GateSheet open={askGate} onOpenChange={setAskGate} onDone={() => { submit.reset(); if (body) submit.mutate(body); }} />
    </>
  );
}
