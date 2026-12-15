import * as Checkbox from '@radix-ui/react-checkbox';
import * as Radio from '@radix-ui/react-radio-group';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { unwrap } from '../api/client.ts';
import { ApiFailure } from '../api/errors.ts';
import { useMe, useQuiz, useTree } from '../api/hooks.ts';
import { api } from '../api/index.ts';
import { useBoot } from '../boot.tsx';
import { guessBody, parseTreeParam } from '../flows/guess.ts';
import { useI18n } from '../i18n/index.tsx';
import { haptic } from '../telegram/index.ts';
import { Tree } from '../tree/Tree.tsx';
import { Button } from '../ui/Button.tsx';
import { Screen } from '../ui/Screen.tsx';
import { ShareSheet } from '../ui/ShareSheet.tsx';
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
  const submit = useMutation({
    mutationFn: (body: NonNullable<ReturnType<typeof guessBody>>) => unwrap(api.POST('/v1/trees/{id}/guess', { params: { path: { id: id! } }, body })),
    onSuccess: async () => { haptic.notify('success'); await qc.invalidateQueries({ queryKey: ['trees', id] }); },
  });

  if (boot.status === 'pending' || (ready && (tree.isPending || quiz.isPending))) return <Skeleton rows={4} />;
  if (boot.status !== 'ready') return <BootError boot={boot} retry={retry} />;
  if (id === null) return <ErrorState error={new ApiFailure(404, 'NOT_FOUND')} />;
  const err = tree.error ?? quiz.error ?? submit.error;
  if (err) return <ErrorState error={err} onRetry={tree.error || quiz.error ? () => { void tree.refetch(); void quiz.refetch(); } : () => submit.reset()} />;
  const data = tree.data!, qz = quiz.data!;
  const owner = data.ownerName;
  const mine = <Button variant="ghost" onClick={() => navigate('/home', { replace: true })}>{t('uiMakeMine')}</Button>;

  if (submit.data) {
    return (
      <Screen title={t('uiGuessResult', { score: submit.data.score })} hint={t('uiGuessHung')} footer={mine}>
        <Tree ornaments={tree.data!.ornaments} />
        <ShareSheet treeId={id} ownerName={owner} />
      </Screen>
    );
  }
  if (qz.alreadyGuessed) return <Screen title={t('uiGuessGreeting', { name: owner })} hint={t('uiGuessAlready')} footer={mine}><Tree ornaments={data.ornaments} /></Screen>;
  if (step < 0) {
    return (
      <Screen title={t('uiGuessGreeting', { name: owner })} hint={t('uiGuessIntro', { name: owner })} footer={<Button variant="accent" onClick={() => setStep(0)}>{t('uiGuessStart')}</Button>}>
        <Tree ornaments={data.ornaments} />
      </Screen>
    );
  }
  const questions = [...qz.questions].sort((a, b) => a.position - b.position);
  if (step < questions.length) {
    const q = questions[step]!, picked = answers[step];
    return (
      <Screen title={t('uiQuestionOf', { n: step + 1, total: questions.length })} footer={<><Button disabled={picked == null} onClick={() => setStep(step + 1)}>{t('uiNext')}</Button>{step > 0 && <Button variant="ghost" onClick={() => setStep(step - 1)}>{t('uiBack')}</Button>}</>}>
        <div role="progressbar" aria-valuemin={0} aria-valuemax={questions.length} aria-valuenow={step + 1} aria-label={t('uiQuestionOf', { n: step + 1, total: questions.length })} className="h-2 overflow-hidden rounded-full bg-surface-2"><div className="h-full bg-accent" style={{ width: `${((step + 1) / questions.length) * 100}%` }} /></div>
        <h2 className="text-xl">{q.body}</h2>
        <Radio.Root key={step} value={picked == null ? '' : String(picked)} onValueChange={(v) => { haptic.select(); setAnswers(answers.map((a, i) => (i === step ? Number(v) : a))); }} aria-label={q.body} className="flex flex-col gap-2">
          {q.options.map((o, i) => <Radio.Item key={i} value={String(i)} className="flex min-h-12 items-center justify-between rounded-(--radius-base) border border-line bg-surface px-4 text-left text-lg data-[state=checked]:border-accent data-[state=checked]:bg-surface-2"><span>{o}</span><Radio.Indicator aria-hidden className="text-accent">●</Radio.Indicator></Radio.Item>)}
        </Radio.Root>
      </Screen>
    );
  }
  const shown = name ?? me.data?.firstName ?? '';
  const body = guessBody(answers, shown, hide, t('uiAnonymous'));
  return (
    <Screen title={t('uiYourName')} footer={<><Button variant="accent" disabled={!body || submit.isPending} onClick={() => body && submit.mutate(body)}>{t('uiHang')}</Button><Button variant="ghost" onClick={() => setStep(step - 1)}>{t('uiBack')}</Button></>}>
      <label className="flex flex-col gap-1">
        <span>{t('uiYourName')}</span>
        <input value={hide ? t('uiAnonymous') : shown} disabled={hide} maxLength={32} onChange={(e) => setName(e.target.value)} className="min-h-12 rounded-(--radius-base) border border-line bg-surface px-3 text-lg disabled:opacity-60" />
      </label>
      <div className="flex items-center gap-3">
        <Checkbox.Root id="hide-name" checked={hide} onCheckedChange={(v) => setHide(v === true)} className="flex h-7 w-7 items-center justify-center rounded-md border-2 border-accent data-[state=checked]:bg-accent"><Checkbox.Indicator className="font-bold text-accent-ink">✓</Checkbox.Indicator></Checkbox.Root>
        <label htmlFor="hide-name">{t('uiHideName')}</label>
      </div>
    </Screen>
  );
}
