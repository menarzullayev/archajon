import '../styles/lazy.css';
import { Radio } from '../ui/Radio.tsx';
import { Check } from '@phosphor-icons/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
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
import { ANSWER_SPOTS } from '../tree/tiers.ts';
import { Confetti, ScenePine } from '../ui/art.tsx';
import { Chip } from '../ui/Chip.tsx';
import { GateSheet } from '../ui/GateSheet.tsx';
import { asLevel, LEVEL_KEYS } from '../flows/levels.ts';
import { GiftSheet, ReportSheet, ReviewList } from './GuessExtras.tsx';
import { GuessIntroPanel, GuessOfferCard } from './GuessIntro.tsx';
import { GiftReveal } from './GiftReveal.tsx';
import { Button } from '../ui/Button.tsx';
import { DotProgress } from '../ui/Progress.tsx';
import { QuickPick } from '../ui/QuickPick.tsx';
import { CheckRow } from '../ui/Option.tsx';
import { Named } from '../ui/Named.tsx';
import { Screen } from '../ui/Screen.tsx';
import { ShareSheet } from '../ui/ShareSheetLazy.tsx';
import { BootError, ErrorState, Skeleton } from '../ui/States.tsx';

const LETTERS = 'ABCDEFGH';

/** quick mode: a picked picture card shows its pop before the next question opens */
const QUICK_NEXT_MS = 380;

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
  const [step, setStep] = useState(-1); // -1 greeting, then one step per question, then the name
  const [answers, setAnswers] = useState<(number | null)[]>([]);
  // one answer per question of this tree: 10, or 8 on a quick tree (idea 1)
  const count = quiz.data?.questions.length ?? 0;
  useEffect(() => { if (count > 0 && answers.length !== count) setAnswers(Array<number | null>(count).fill(null)); }, [count]);
  const advance = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(advance.current), []);
  const [name, setName] = useState<string | null>(null);
  const [hide, setHide] = useState(false);
  const [gift, setGift] = useState(false);
  const [report, setReport] = useState(false);
  const [opened, setOpened] = useState(false);   // the result comes in a gift box, opened by a tap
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
  if (missing) return <Screen name="guess-missing" align="center" art={<ScenePine name="guess-missing.art" mood="sleep" className="mt-4 w-56" />} title={t('uiTreeNotFound')} hint={t('uiTreeNotFoundBody')} footer={<Button name="guess-missing.make-mine-button" variant="accent" onClick={() => navigate('/home', { replace: true })}>{t('uiMakeMine')}</Button>} />;
  const closed = [tree.error, quiz.error].some((e) => e instanceof ApiFailure && e.code === 'TREE_CLOSED');
  if (closed) return <Screen name="guess-closed" align="center" art={<ScenePine name="guess-closed.art" mood="sleep" className="mt-4 w-56" />} title={t('uiGuessClosed')} hint={t('uiGuessClosedBody')} footer={<Button name="guess-closed.make-mine-button" variant="accent" onClick={() => navigate('/home', { replace: true })}>{t('uiMakeMine')}</Button>} />;
  if (submit.isPending) return <Screen name="guess-calc" align="center" art={<ScenePine name="guess-calc.art" className="mt-4 w-56" />} title={t('uiCalculating')} hint={t('uiCalcHint')}><Skeleton rows={1} /></Screen>;
  const err = tree.error ?? quiz.error ?? (gateRefused ? null : submit.error);
  if (err) return <ErrorState error={err} onRetry={tree.error || quiz.error ? () => { void tree.refetch(); void quiz.refetch(); } : () => submit.reset()} />;
  const data = tree.data!, qz = quiz.data!;
  const owner = data.ownerName;

  if (submit.data) {
    if (!opened) return <GiftReveal owner={owner} score={submit.data.score} total={answers.length} onDone={() => setOpened(true)} />;
    const hasTree = me.data?.hasTree === true;
    const mine = () => navigate(hasTree ? '/home' : '/create', { replace: true });
    return (
      <Screen name="guess-result" align="center" title={t('uiGuessResult', { score: submit.data.score, total: answers.length })} hint={t('uiGuessHung')} footer={<Button name="guess-result.make-mine-button" variant="accent" icon="sparkles" onClick={mine}>{t(hasTree ? 'uiOfferGoMine' : 'uiMakeMine')}</Button>}
        art={<div className="relative flex w-full flex-col items-center pt-2"><Confetti /><p aria-hidden data-name="guess-result.score" className="relative m-0 font-heading text-display font-black leading-none text-accent-text [text-shadow:0_0_28px_var(--c-glow)]">{submit.data.score}/{answers.length}</p></div>}>
        <GuessOfferCard owner={owner} hasTree={hasTree} />
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Chip name="guess-result.level-chip" icon="trophy" tone="gold">{t('uiLevelNow', { level: t(LEVEL_KEYS[asLevel(submit.data.level)]) })}</Chip>
          {daily.data && daily.data.gift.streak > 0 && <Chip name="guess-result.streak-chip" icon="bolt" tone="gold">{t('uiDailyStreak', { n: daily.data.gift.streak })}</Chip>}
        </div>
        {daily.data && <button type="button" data-name="guess-result.tasks-button" onClick={() => navigate('/tasks')} data-testid="result-tasks" className="glass-chip press min-h-12 rounded-full px-4 text-sm font-bold">{t('uiResultTasks', { done: daily.data.tasks.filter((x) => x.state !== 'open').length, total: daily.data.tasks.length })}</button>}
        <Tree ornaments={tree.data!.ornaments} growth={submit.data.guessCount} ribbon={owner} />
        <ReviewList questions={[...qz.questions].sort((a, b) => a.position - b.position)} answers={answers} correct={submit.data.correctAnswers} />
        <p data-name="guess-result.keep-spot" className="m-0 text-center text-sm font-bold text-muted">{t('uiKeepSpot')}</p>
        <div className="flex w-full flex-col gap-2">
          <Button name="guess-result.wish-button" variant="ghost" icon="mail" className="glass-chip" onClick={() => navigate(`/letter/new/${id}`)}>{t('uiWriteWish')}</Button>
          <Button name="guess-result.gift-button" variant="ghost" icon="star" className="glass-chip" onClick={() => setGift(true)}>{t('uiGiftTitle')}</Button>
          <Button name="guess-result.report-button" variant="text" onClick={() => setReport(true)}>{t('uiReport')}</Button>
        </div>
        <div data-name="guess-result.share-panel" className="glass-panel w-full p-4 text-start"><ShareSheet treeId={id} ownerName={owner} quiet /></div>
        <GiftSheet treeId={id} open={gift} onOpenChange={setGift} />
        <ReportSheet treeId={id} open={report} onOpenChange={setReport} />
      </Screen>
    );
  }
  // idea 34: an unlocked second attempt opens the quiz again; the screen shows the progress otherwise
  if (qz.alreadyGuessed && !qz.retry?.available) return <Screen name="guess-already" align="center" title={t('uiGuessGreeting', { name: owner })} titleNode={<Named text={t('uiGuessGreeting', { name: owner })} names={[owner]} />} hint={qz.retry?.used ? t('uiRetryUsed') : qz.retry ? t('uiRetryProgress', { n: qz.retry.invites, need: qz.retry.need }) : t('uiGuessAlready')} footer={<Button name="guess-already.make-mine-button" variant="accent" icon="sparkles" onClick={() => navigate('/home', { replace: true })}>{t('uiMakeMine')}</Button>} art={<Tree ornaments={data.ornaments} growth={data.guessCount} ribbon={owner} />} />;
  if (step < 0) {
    return (
      <Screen name="guess-intro" align="center" title={t('uiGuessGreeting', { name: owner })} titleNode={<Named text={t('uiGuessGreeting', { name: owner })} names={[owner]} />} hint={t('uiGuessIntro', { name: owner })} hintNode={<Named text={t('uiGuessIntro', { name: owner })} names={[owner]} />} footer={<Button name="guess-intro.start-button" variant="accent" trailing="arrowRight" onClick={() => setStep(0)}>{t('uiGuessStart')}</Button>} art={<Tree ornaments={data.ornaments} growth={data.guessCount} ribbon={owner} />}>
        <GuessIntroPanel owner={owner} guessCount={data.guessCount} ornaments={data.ornaments} />
      </Screen>
    );
  }
  const questions = [...qz.questions].sort((a, b) => a.position - b.position);
  const quick = questions.length > 0 && questions.every((q) => q.options.length === 2);   // quick mode: two picture cards
  const nextLabel = step === questions.length - 1 ? t('uiDone') : t('uiNext');   // the last question hands over to the name step
  if (step < questions.length && quick) {
    const q = questions[step]!;
    const pick = (i: number) => {
      setAnswers(answers.map((a, k) => (k === step ? i : a)));
      clearTimeout(advance.current);
      advance.current = setTimeout(() => setStep(step + 1), QUICK_NEXT_MS);   // quick mode: the tap answers and moves on
    };
    return (
      <Screen name="guess-quick" step title={t('uiQuestionOf', { n: step + 1, total: questions.length })} hint={t('uiQuickHint')} footer={step > 0 ? <Button name="guess-quick.back-button" variant="text" onClick={() => { clearTimeout(advance.current); setStep(step - 1); }}>{t('uiBack')}</Button> : undefined}>
        <QuickPick name="guess-quick.question" n={step + 1} total={questions.length} label={t('uiQuestionOf', { n: step + 1, total: questions.length })} body={q.body} options={q.options} emojis={q.emojis} value={answers[step]} onPick={pick} />
      </Screen>
    );
  }
  if (step < questions.length) {
    const q = questions[step]!, picked = answers[step];
    return (
      <Screen name="guess-question" step title={t('uiQuestionOf', { n: step + 1, total: questions.length })} action={{ label: nextLabel, disabled: picked == null, onClick: () => setStep(step + 1) }} footer={<><Button name="guess-question.next-button" variant="accent" disabled={picked == null} onClick={() => setStep(step + 1)}>{nextLabel}</Button>{step > 0 && <Button name="guess-question.back-button" variant="text" onClick={() => setStep(step - 1)}>{t('uiBack')}</Button>}</>}>
        {daily.data && daily.data.gift.streak > 0 && <div className="flex justify-center"><Chip name="guess-question.streak-chip" icon="bolt" tone="gold">{t('uiDailyStreak', { n: daily.data.gift.streak })}</Chip></div>}
        <GuessQuestion n={step + 1} total={questions.length} label={t('uiQuestionOf', { n: step + 1, total: questions.length })} chip={owner} treeTitle={data.title} body={q.body} options={q.options} emojis={q.emojis} value={picked} onPick={(i) => setAnswers(answers.map((a, k) => (k === step ? i : a)))} />
      </Screen>
    );
  }
  const shown = name ?? me.data?.firstName ?? '';
  const body = guessBody(answers, shown, hide, t('uiAnonymous'));
  return (
    <>
      <Screen name="guess-name" title={t('uiYourName')} action={{ label: t('uiHang'), disabled: !body || submit.isPending, busy: submit.isPending, onClick: () => { if (body) submit.mutate(body); } }} footer={<><Button name="guess-name.hang-button" variant="accent" icon="sparkles" disabled={!body || submit.isPending} onClick={() => body && submit.mutate(body)}>{t('uiHang')}</Button><Button name="guess-name.back-button" variant="text" onClick={() => setStep(step - 1)}>{t('uiBack')}</Button></>}>
        {/* idea 42: the friend's ball on a small tree, its name updating while they type ("Anonim" when hidden) */}
        <div data-name="guess-name.preview" className="pointer-events-none relative h-56 w-full overflow-hidden" aria-hidden>
          <Tree ornaments={[{ slot: 0, displayName: hide ? t('uiAnonymous') : shown, score: answers.filter((x) => x != null).length, spot: ANSWER_SPOTS[0] }]} places={false} />
        </div>
        <div data-name="guess-name.panel" className="glass-panel flex flex-col gap-4 p-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="guess-name" data-name="guess-name.name-label" className="sr-only">{t('uiYourName')}</label>
            <input id="guess-name" data-name="guess-name.name-input" value={hide ? t('uiAnonymous') : shown} disabled={hide} maxLength={32} onChange={(e) => setName(e.target.value)} className="glass-chip min-h-(--size-input) w-full rounded-(--radius-base) px-4 text-lg font-bold text-ink disabled:opacity-60" />
          </div>
          <CheckRow name="guess-name.hide-check" id="hide-name" checked={hide} onChange={setHide}>{t('uiHideName')}</CheckRow>
        </div>
      </Screen>
      <GateSheet open={askGate} onOpenChange={setAskGate} onDone={() => { submit.reset(); if (body) submit.mutate(body); }} />
    </>
  );
}

/** The question step (night redesign 2026-12-20): gold dots, a frosted card with the question in large type, and frosted option rows.
 *  The picked row turns gold with a check. The options stay a Radix radio group (one pick, the footer's Next moves on). */
function GuessQuestion({ n, total, label, chip, treeTitle, body, options, emojis, value, onPick }: { n: number; total: number; label: string; chip: string; treeTitle?: string | null; body: string; options: readonly string[]; emojis?: readonly string[] | null | undefined; value: number | null | undefined; onPick: (i: number) => void }) {
  return (
    <div className="flex w-full flex-col gap-3">
      {treeTitle && <p data-name="guess-question.tree-title" className="m-0 truncate text-center font-heading text-sm font-bold text-muted">{treeTitle}</p>}
      <DotProgress name="guess-question.dots" value={n} max={total} label={label} />
      <section data-name="guess-question.card" className="glass-panel flex flex-col items-start gap-3 p-5">
        {chip && <Chip name="guess-question.owner-chip">{chip}</Chip>}
        <h2 data-name="guess-question.body" className="m-0 font-heading text-2xl leading-snug font-black text-start">{body}</h2>
      </section>
      <Radio.Root key={`${n}:${body}`} data-name="guess-question.options" value={value == null ? '' : String(value)} onValueChange={(v) => { haptic.select(); onPick(Number(v)); }} aria-label={body} className="flex flex-col gap-2.5">
        {options.map((o, i) => (
          <Radio.Item key={i} value={String(i)} data-name="guess-question.option-button" className="guess-option group press flex min-h-16 w-full items-center gap-3 rounded-(--radius-base) px-3 py-3 text-start text-lg font-bold">
            <span aria-hidden className={`grid h-9 w-9 shrink-0 place-items-center rounded-full font-heading font-black ${emojis?.[i] ? 'bg-accent/15 text-xl' : 'bg-primary text-base text-primary-ink'}`}>{emojis?.[i] ?? LETTERS[i] ?? i + 1}</span>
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
