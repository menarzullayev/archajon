import '../styles/lazy.css';
import * as Radio from '@radix-ui/react-radio-group';
import { Check } from '@phosphor-icons/react';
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
import { Confetti, ScenePine } from '../ui/art.tsx';
import { Chip } from '../ui/Chip.tsx';
import { GateSheet } from '../ui/GateSheet.tsx';
import { asLevel, LEVEL_KEYS } from '../flows/levels.ts';
import { GiftSheet, ReportSheet, ReviewList } from './GuessExtras.tsx';
import { GuessIntroPanel, GuessOfferCard } from './GuessIntro.tsx';
import { Button } from '../ui/Button.tsx';
import { DotProgress } from '../ui/Progress.tsx';
import { CheckRow } from '../ui/Option.tsx';
import { Screen } from '../ui/Screen.tsx';
import { ShareSheet } from '../ui/ShareSheetLazy.tsx';
import { BootError, ErrorState, Skeleton } from '../ui/States.tsx';

const LETTERS = 'ABCDEFGH';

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
  const makeMine = <Button variant="accent" icon="sparkles" onClick={() => navigate('/home', { replace: true })}>{t('uiMakeMine')}</Button>;

  if (submit.data) {
    return (
      <Screen align="center" title={t('uiGuessResult', { score: submit.data.score })} hint={t('uiGuessHung')} footer={makeMine}
        art={<div className="relative flex w-full flex-col items-center pt-2"><Confetti /><p aria-hidden className="relative m-0 font-heading text-display font-black leading-none text-accent-text [text-shadow:0_0_28px_var(--c-glow)]">{submit.data.score}/10</p></div>}>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Chip icon="trophy" tone="gold">{t('uiLevelNow', { level: t(LEVEL_KEYS[asLevel(submit.data.level)]) })}</Chip>
          {daily.data && daily.data.gift.streak > 0 && <Chip icon="bolt" tone="gold">{t('uiDailyStreak', { n: daily.data.gift.streak })}</Chip>}
        </div>
        {daily.data && <button type="button" onClick={() => navigate('/tasks')} data-testid="result-tasks" className="glass-chip press min-h-12 rounded-full px-4 text-sm font-bold">{t('uiResultTasks', { done: daily.data.tasks.filter((x) => x.state !== 'open').length, total: daily.data.tasks.length })}</button>}
        <Tree ornaments={tree.data!.ornaments} ribbon={owner} />
        <ReviewList questions={[...qz.questions].sort((a, b) => a.position - b.position)} answers={answers} correct={submit.data.correctAnswers} />
        <GuessOfferCard />
        <div className="flex w-full flex-col gap-2">
          <Button variant="ghost" icon="mail" className="glass-chip" onClick={() => navigate(`/letter/new/${id}`)}>{t('uiWriteWish')}</Button>
          <Button variant="ghost" icon="star" className="glass-chip" onClick={() => setGift(true)}>{t('uiGiftTitle')}</Button>
          <Button variant="text" onClick={() => setReport(true)}>{t('uiReport')}</Button>
        </div>
        <div className="glass-panel w-full p-4 text-start"><ShareSheet treeId={id} ownerName={owner} quiet /></div>
        <GiftSheet treeId={id} open={gift} onOpenChange={setGift} />
        <ReportSheet treeId={id} open={report} onOpenChange={setReport} />
      </Screen>
    );
  }
  if (qz.alreadyGuessed) return <Screen align="center" title={t('uiGuessGreeting', { name: owner })} hint={t('uiGuessAlready')} footer={makeMine} art={<Tree ornaments={data.ornaments} ribbon={owner} />} />;
  if (step < 0) {
    return (
      <Screen align="center" title={t('uiGuessGreeting', { name: owner })} hint={t('uiGuessIntro', { name: owner })} footer={<Button variant="accent" trailing="arrowRight" onClick={() => setStep(0)}>{t('uiGuessStart')}</Button>} art={<Tree ornaments={data.ornaments} ribbon={owner} />}>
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
        <GuessQuestion n={step + 1} total={questions.length} label={t('uiQuestionOf', { n: step + 1, total: questions.length })} chip={owner} body={q.body} options={q.options} value={picked} onPick={(i) => setAnswers(answers.map((a, k) => (k === step ? i : a)))} />
      </Screen>
    );
  }
  const shown = name ?? me.data?.firstName ?? '';
  const body = guessBody(answers, shown, hide, t('uiAnonymous'));
  return (
    <>
      <Screen title={t('uiYourName')} action={{ label: t('uiHang'), disabled: !body || submit.isPending, busy: submit.isPending, onClick: () => { if (body) submit.mutate(body); } }} footer={<><Button variant="accent" icon="sparkles" disabled={!body || submit.isPending} onClick={() => body && submit.mutate(body)}>{t('uiHang')}</Button><Button variant="text" onClick={() => setStep(step - 1)}>{t('uiBack')}</Button></>}>
        <div className="glass-panel flex flex-col gap-4 p-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="guess-name" className="font-semibold">{t('uiYourName')}</label>
            <input id="guess-name" value={hide ? t('uiAnonymous') : shown} disabled={hide} maxLength={32} onChange={(e) => setName(e.target.value)} className="glass-chip min-h-(--size-input) w-full rounded-(--radius-base) px-4 text-lg font-bold text-ink disabled:opacity-60" />
          </div>
          <CheckRow id="hide-name" checked={hide} onChange={setHide}>{t('uiHideName')}</CheckRow>
        </div>
      </Screen>
      <GateSheet open={askGate} onOpenChange={setAskGate} onDone={() => { submit.reset(); if (body) submit.mutate(body); }} />
    </>
  );
}

/** The question step (night redesign 2026-12-20): gold dots, a frosted card with the question in large type, and frosted option rows.
 *  The picked row turns gold with a check. The options stay a Radix radio group (one pick, the footer's Next moves on). */
function GuessQuestion({ n, total, label, chip, body, options, value, onPick }: { n: number; total: number; label: string; chip: string; body: string; options: readonly string[]; value: number | null | undefined; onPick: (i: number) => void }) {
  return (
    <div className="flex w-full flex-col gap-3">
      <DotProgress value={n} max={total} label={label} />
      <section className="glass-panel flex flex-col items-start gap-3 p-5">
        {chip && <Chip>{chip}</Chip>}
        <h2 className="m-0 font-heading text-2xl leading-snug font-black text-start">{body}</h2>
      </section>
      <Radio.Root key={`${n}:${body}`} value={value == null ? '' : String(value)} onValueChange={(v) => { haptic.select(); onPick(Number(v)); }} aria-label={body} className="flex flex-col gap-2.5">
        {options.map((o, i) => (
          <Radio.Item key={i} value={String(i)} className="guess-option group press flex min-h-16 w-full items-center gap-3 rounded-(--radius-base) px-3 py-3 text-start text-lg font-bold">
            <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary font-heading text-base font-black text-primary-ink">{LETTERS[i] ?? i + 1}</span>
            <span className="min-w-0 flex-1">{o}</span>
            <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-full border-2 border-line text-accent-ink group-data-[state=checked]:border-accent group-data-[state=checked]:bg-accent">
              <Radio.Indicator><Check size={18} weight="bold" /></Radio.Indicator>
            </span>
          </Radio.Item>
        ))}
      </Radio.Root>
    </div>
  );
}
