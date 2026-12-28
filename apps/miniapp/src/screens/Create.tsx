import '../styles/lazy.css';
import { uzGenitive } from '@archajon/shared/uz-grammar';
import { kkGenitive } from '@archajon/shared/kk-grammar';
import { trGenitive } from '@archajon/shared/tr-grammar';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TOPIC_EXAMPLE } from '@archajon/shared/topic-examples';
import { useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { MagnifyingGlass, PencilSimpleLine, Shuffle } from '@phosphor-icons/react';
import { api } from '../api/index.ts';
import { unwrap } from '../api/client.ts';
import { ApiFailure } from '../api/errors.ts';
import { useBoot } from '../boot.tsx';
import { useI18n } from '../i18n/index.tsx';
import type { Key } from '../i18n/translate.ts';
import { answer, back, clearDraft, countOf, editCurrent, fixAnswer, isNewTopic, loadDraft, next, ornamentOf, ownOk, replaceCurrent, saveDraft, shuffleCurrent, titleOk, toRequest, TOPICS, withOwn, withQuestions, type Draft, type Question as Q, type Topic, emptyDraft, toRoundRequest } from '../flows/draft.ts';
import { myTreesQuery, useMe } from '../api/hooks.ts';
import { useDraftProgress } from '../flows/draft-progress.ts';
import { haptic, telegramFirstName } from '../telegram/index.ts';
import { sfx } from '../audio/sfx.ts';
import { useBackButton } from '../telegram/useBackButton.ts';
import { Button } from '../ui/Button.tsx';
import { Field } from '../ui/Option.tsx';
import { Question } from '../ui/Question.tsx';
import { QuickPick } from '../ui/QuickPick.tsx';
import { questionsFor } from '@archajon/shared/quiz';
import { SOCIAL_CACHE_MS, countLabel, counterLabel, leaderId } from '@archajon/shared/social-proof';
import { Sheet } from '../ui/Sheet.tsx';
import { ErrorState, Skeleton } from '../ui/States.tsx';
import { NightScene } from './home/NightHome.tsx';
import { OwnQuestion } from './OwnQuestion.tsx';
import type { Ornament } from '../tree/layout.ts';
import { ANSWER_SPOTS } from '../tree/tiers.ts';

export const TOPIC_KEYS: Record<Topic, Key> = {
  quick: 'uiTopicQuick', playful: 'uiTopicPlayful', friends: 'uiTopicFriends', sweetheart: 'uiTopicSweetheart', family: 'uiTopicFamily', colleagues: 'uiTopicColleagues', classmates: 'uiTopicClassmates', sport: 'uiTopicSport',
  followers: 'uiTopicFollowers', students: 'uiTopicStudents', neighbours: 'uiTopicNeighbours', mixed: 'uiTopicMixed', own: 'uiTopicOwn',
};
const TOPIC_DESC: Record<Topic, Key> = {
  quick: 'uiTopicDescQuick', playful: 'uiTopicDescPlayful', friends: 'uiTopicDescFriends', sweetheart: 'uiTopicDescSweetheart', family: 'uiTopicDescFamily', colleagues: 'uiTopicDescColleagues', classmates: 'uiTopicDescClassmates', sport: 'uiTopicDescSport',
  followers: 'uiTopicDescFollowers', students: 'uiTopicDescStudents', neighbours: 'uiTopicDescNeighbours', mixed: 'uiTopicDescMixed', own: 'uiTopicDescOwn',
};
/** The actions pinned to the bottom of a panel: frosted, so what scrolls under them does not show through their text buttons. */
const PINNED = 'sticky bottom-0 z-20 -mx-4 -mb-4 rounded-t-2xl rounded-b-(--radius-dialog) bg-bg/85 px-4 pb-4 backdrop-blur-xl';
const POOL = 50;   // the API's list limit: ten questions + forty for "another question" and the bank
const emoji = (topic: Topic) => `${import.meta.env.BASE_URL}emoji/topic-${topic}.webp`;
const PANEL = 'glass-panel glass-panel-strong relative z-10 mx-edge mb-2 flex flex-col gap-3 p-4';

/** quick mode: a picked picture card shows its pop before the next question opens */
const QUICK_NEXT_MS = 380;

/** Topic -> 10 questions (8 picture pairs in quick mode, idea 1) (answers saved per step) -> name -> POST /v1/trees, all on the night scene with the tree on top (owner decisions 24-28). */
export function Create() {
  const { t, lang } = useI18n();
  const { launch } = useBoot();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [resumed] = useState(() => { const d = loadDraft(); return d.questions.length > 0; });
  // idea 49: ?round=<origin>&topic=<topic> is a new round of a series: its own draft, the series topic, no title
  const [params] = useSearchParams();
  const roundOf = params.get('round');
  const roundTopic = params.get('topic') as Topic | null;
  const [d, setD] = useState<Draft>(() => (roundOf ? emptyDraft : loadDraft()));
  const [own, setOwn] = useState(false);
  const [editing, setEditing] = useState(false);
  const [bank, setBank] = useState(false);
  const update = (f: (x: Draft) => Draft) => setD((x) => f(x));
  // the name in the owner's language's genitive (uz: "Alining archasi", tr: "Ali'nin ağacı", kk: "Әлінің шыршасы"); when the rule cannot read the name, the neutral form: "Ali — ağaç"
  const suggested = (n: string) => {
    const g = lang === 'uz' ? uzGenitive(n) : lang === 'tr' ? trGenitive(n) : lang === 'kk' ? kkGenitive(n) : null;
    const title = g ? t('uiTitleSuggest', { name: g }) : lang === 'tr' ? `${n} — ağaç` : lang === 'kk' ? `${n} — шырша` : t('uiTitleSuggest', { name: n });
    return [...title].slice(0, 32).join('');
  };
  useEffect(() => { if (!roundOf) saveDraft(d); }, [d]);
  // the review opens with a ready name, so the tree is one tap away; a name the person cleared stays cleared
  const total = countOf(d);
  const review = d.index >= total;
  useEffect(() => { const n = telegramFirstName(launch.initData); if (review && n) update((x) => (x.title ? x : { ...x, title: suggested(n) })); }, [review]);
  useEffect(() => { setEditing(d.topic === 'own' && !!d.questions[d.index] && !d.questions[d.index]!.own); }, [d.index, d.topic]);   // "own": the editor opens on every question
  useBackButton(() => { if (own) setOwn(false); else if (editing) setEditing(false); else if (d.questions.length && (d.index > 0 || d.fixing)) update(back); else if (d.questions.length) update((x) => ({ ...x, questions: [], answers: [], pool: [], topic: null, index: 0 })); else navigate('/home', { replace: true }); });

  const me = useMe(d.questions.length === 0);   // the join date decides who sees the "Yangi" badge (decision 101)

  const taken = new Set((useQuery({ ...myTreesQuery(api), enabled: d.questions.length === 0 }).data?.trees ?? []).map((x) => x.topic));   // idea 43: one tree per topic
  // idea 6: social proof on the create steps (real people's choices, rounded; cached on the server and here)
  const social = useQuery({ queryKey: ['social-proof'], queryFn: () => unwrap(api.GET('/v1/social-proof')), enabled: d.questions.length === 0, staleTime: SOCIAL_CACHE_MS, retry: false });
  const socialTopicLeader = leaderId(social.data?.topics ?? {});

  const load = useMutation({
    mutationFn: async (topic: Topic) => {
      const r = await unwrap(api.GET('/v1/questions', { params: { query: { topic, lang, limit: POOL, ...(roundOf ? { exceptSeries: roundOf } : {}) } } }));
      if (r.questions.length < questionsFor(topic)) throw new ApiFailure(503, 'NOT_CONFIGURED'); // the bank has too few questions for this topic yet
      return { topic, questions: r.questions };
    },
    onSuccess: ({ topic, questions }) => update((x) => withQuestions(x, topic, questions)),
  });
  // a round opens straight on the series topic: its question bank, without the topic grid
  useEffect(() => { if (roundOf && roundTopic && d.questions.length === 0 && d.topic === null) load.mutate(roundTopic); }, [roundOf, roundTopic]);
  const createRound = useMutation({
    mutationFn: (body: NonNullable<ReturnType<typeof toRoundRequest>>) => unwrap(api.POST('/v1/trees/{id}/rounds', { params: { path: { id: roundOf ?? '' } }, body })),
    onSuccess: async () => { haptic.notify('success'); clearDraft(); await qc.invalidateQueries({ queryKey: ['trees'] }); navigate('/tree/rounds', { replace: true }); },
  });
  const create = useMutation({
    mutationFn: (body: NonNullable<ReturnType<typeof toRequest>>) => unwrap(api.POST('/v1/trees', { body })),
    onSuccess: async () => { haptic.notify('success'); clearDraft(); await qc.invalidateQueries({ queryKey: ['trees', 'me'] }); navigate('/home', { replace: true }); },
  });

  const name = telegramFirstName(launch.initData);
  const heading = useRef<HTMLHeadingElement>(null);
  // every step moves the focus to its title, as Screen does (screen readers hear the new step)
  useEffect(() => { heading.current?.focus(); }, [d.index, d.questions.length, editing]);
  const answered = d.answers.filter((a) => a != null).length;
  // every answer hangs an ornament, from the bottom of the tree up; only the last one says its answer, so the small tree stays readable
  const [fresh, setFresh] = useState<number | null>(null);
  const hung = d.answers.flatMap((a, i) => (a == null ? [] : [{ slot: i, displayName: d.questions[i]!.options[a]!, score: i, glyph: ornamentOf(d.questions[i]!, i, a), spot: ANSWER_SPOTS[i], quiet: i !== fresh || i !== d.index }]));
  useDraftProgress(d.questions.length > 0 && d.topic !== 'quick' ? answered : 0);   // decision 56 (the bot's "N left" counts classic trees; a quick tree takes 90 s)
  // quick mode: a tap answers and the next question opens by itself
  const advance = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(advance.current), []);

  if (load.isPending) return <Skeleton rows={4} />;
  if (load.error) return <ErrorState error={load.error} onRetry={() => load.reset()} />;

  if (d.questions.length === 0) {
    return (
      <Scene name="create.topic-screen" owner={name} ornaments={hung} top={<StepTitle ref={heading} name="create.topic" text={t('uiTopicTitle')} />}>
        <div data-name="create.quick-offer" className="relative z-10 mx-edge mb-2">
          <QuickCard taken={taken.has('quick')} isNew={isNewTopic('quick', me.data?.createdAt, Date.now())} onPick={() => { haptic.select(); load.mutate('quick'); }} />
        </div>
        <section data-name="create.topic-panel" className={PANEL} data-testid="topic-list">
          <p data-name="create.topic-pick" className="m-0 text-sm font-bold text-muted">{t('uiTopicPick')}</p>
          {counterLabel(social.data?.created ?? 0) && <p data-name="create.social-counter" className="m-0 text-xs font-bold text-muted">{t('uiSocialCreated').replace('{n}', counterLabel(social.data?.created ?? 0)!)}</p>}
          <ul data-name="create.topic-list" className="m-0 grid grid-cols-2 gap-2 p-0">
            {TOPICS.filter((tp) => tp !== 'quick').map((tp) => {
              const example = TOPIC_EXAMPLE[lang]?.[tp]?.replace('{name}', () => name ?? t('uiTopicPlayfulYou'));   // a real question of this topic in this language (checked in CI)
              const isNew = isNewTopic(tp, me.data?.createdAt, Date.now());
              return (
                <li key={tp} className="list-none">
                  <button type="button" data-name="create.topic-button" disabled={taken.has(tp)} onClick={() => { haptic.select(); load.mutate(tp); }} className="press flex h-full min-h-32 w-full flex-col items-start gap-1.5 rounded-(--radius-base) border border-white/10 bg-white/6 p-2.5 text-start disabled:opacity-60">
                    <span className="flex w-full items-center justify-between gap-1">
                      <img data-name="create.topic-image" src={emoji(tp)} alt="" width={36} height={36} className="shrink-0" />
                      {taken.has(tp) ? <span data-name="create.topic-taken-badge" className="shrink-0 whitespace-nowrap rounded-full bg-primary px-1.5 text-[0.625rem] font-bold text-primary-ink">{t('uiTopicTaken')}</span> : isNew && <span data-name="create.topic-new-badge" className="shrink-0 whitespace-nowrap rounded-full bg-accent px-1.5 text-[0.625rem] font-bold text-accent-ink">{t('uiNewBadge')}</span>}
                    </span>
                    <span data-name="create.topic-name" className="font-heading text-sm leading-tight font-black">{t(TOPIC_KEYS[tp])}</span>
                    {countLabel(social.data?.topics[tp] ?? 0) && <span data-name="create.topic-count" className="text-xs font-bold text-muted">{t('uiSocialPicked').replace('{n}', countLabel(social.data?.topics[tp] ?? 0)!)}</span>}
                    {socialTopicLeader === tp && <span data-name="create.topic-popular" className="shrink-0 whitespace-nowrap rounded-full bg-accent px-1.5 text-[0.625rem] font-bold text-accent-ink">{t('uiSocialPopular')}</span>}
                    <span data-name="create.topic-desc" className="line-clamp-2 block text-xs leading-snug text-muted">{example ? `«${example}»` : t(TOPIC_DESC[tp])}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      </Scene>
    );
  }

  if (own && d.index < total) {
    return <OwnQuestion onBack={() => setOwn(false)} onUse={(q) => { update((x) => withOwn(x, q)); setOwn(false); }} />;
  }

  if (review) {
    const body = roundOf ? null : toRequest(d);
    const rb = roundOf ? toRoundRequest(d) : null;
    if (create.error) return <ErrorState error={create.error} onRetry={() => create.reset()} />;
    return (
      <Scene name="create.review-screen" owner={name} ribbon={d.title.trim() || undefined} ornaments={hung} top={<StepTitle ref={heading} name="create.review" text={t('uiCheckTitle')} hint={t('uiCheckHint')} />}>
        {!roundOf && <section data-name="create.name-panel" className={PANEL}>
          <Field name="create.title-input" id="tree-title" label={t('uiTitleLabel')} hint={t('uiTitleHint')} counter={`${[...d.title].length}/32`} value={d.title} maxLength={32} aria-invalid={d.title !== '' && !titleOk(d.title)} onChange={(e) => update((x) => ({ ...x, title: e.target.value }))} />
          {name && !d.title.trim() && (
            <button type="button" data-name="create.title-suggest-button" onClick={() => update((x) => ({ ...x, title: suggested(name) }))} className="glass-chip press min-h-(--size-input) w-full rounded-(--radius-base) px-4 text-start font-bold">{t('uiTitleSuggest', { name })}</button>
          )}
        </section>}
        <section data-name="create.review-panel" className={PANEL}>
          <h2 data-name="create.review-answers-title" className="m-0 font-heading text-h4 font-black">{t('uiCheckAnswers')}</h2>
          <ol data-name="create.review-list" className="m-0 flex list-none flex-col gap-2 p-0">
            {d.questions.map((x, i) => {
              const a = d.answers[i];
              return (
                <li key={i}>
                  <button type="button" data-name="create.review-item-button" onClick={() => { haptic.select(); update((y) => fixAnswer(y, i)); }} className="press flex min-h-16 w-full items-center gap-3 rounded-(--radius-base) border border-white/10 bg-white/6 p-3 text-start">
                    <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-accent/20 text-xl">{a == null ? '?' : ornamentOf(x, i, a)}</span>
                    <span className="min-w-0 flex-1">
                      <span data-name="create.review-item-question" className="line-clamp-2 text-sm font-bold text-muted">{i + 1}. {x.body}</span>
                      <span data-name="create.review-item-answer" className={`line-clamp-2 font-heading font-black ${a == null ? 'text-danger' : ''}`}>{a == null ? t('uiCheckMissing') : x.options[a]}</span>
                    </span>
                    <PencilSimpleLine size={20} aria-hidden className="shrink-0 text-accent-text" />
                  </button>
                </li>
              );
            })}
          </ol>
          <div className={`${PINNED} pt-3`}>
            <Button name="create.submit-button" variant="accent" disabled={roundOf ? !rb || createRound.isPending : !body || create.isPending} onClick={() => (roundOf ? rb && createRound.mutate(rb) : body && create.mutate(body))}>{t('uiCreateSubmit')}</Button>
          </div>
        </section>
      </Scene>
    );
  }

  const q = d.questions[d.index]!;
  const picked = d.answers[d.index];
  const pool = d.pool ?? [];
  if (d.topic === 'quick') {
    const pick = (i: number) => {
      sfx.answer(); setFresh(d.index); update((x) => answer(x, i));
      clearTimeout(advance.current);
      advance.current = setTimeout(() => { sfx.next(); update(next); }, QUICK_NEXT_MS);
    };
    return (
      <Scene name="create.quick-screen" owner={name} ornaments={hung} top={<StepTitle ref={heading} name="create.quick" text={t('uiQuestionOf', { n: d.index + 1, total })} hint={t('uiQuickHint')} />}>
        <section data-name="create.quick-panel" className={PANEL} data-testid="quick-step">
          <QuickPick name="create.quick" n={d.index + 1} total={total} label={t('uiQuestionOf', { n: d.index + 1, total })} body={q.body} options={q.options} emojis={q.emojis} value={picked} onPick={pick} />
          {!d.fixing && d.index > 0 && <Button name="create.quick-back-button" variant="text" className="!min-h-11" onClick={() => { clearTimeout(advance.current); update(back); }}>{t('uiBack')}</Button>}
        </section>
      </Scene>
    );
  }
  return (
    <Scene name="create.question-screen" owner={name} ornaments={hung} top={<StepTitle ref={heading} name="create.question" text={t('uiQuestionOf', { n: d.index + 1, total })} hint={d.index === 0 && resumed && d.answers.some((a) => a != null) ? t('uiResumed') : t('uiPickYours')} />}>
      <section data-name="create.question-panel" className={PANEL} data-testid="question-step">
        {editing ? (
          <Editor key={`${d.index}:${q.body}`} q={q} onCancel={() => setEditing(false)} onSave={(b, o) => { update((x) => editCurrent(x, b, o)); setEditing(false); haptic.notify('success'); }} />
        ) : (
          <>
            <Question name="create.question" n={d.index + 1} total={total} label={t('uiQuestionOf', { n: d.index + 1, total })} chip={d.topic ? t(TOPIC_KEYS[d.topic]) : undefined} body={q.body} options={q.options} emojis={q.emojis} value={picked} onPick={(i) => { sfx.answer(); setFresh(d.index); update((x) => answer(x, i)); }} />
            <div className="grid grid-cols-2 gap-2">
              <Tool name="create.shuffle-button" label={t('uiQShuffle')} disabled={pool.length === 0} onClick={() => { haptic.select(); update(shuffleCurrent); }} testId="q-shuffle"><Shuffle size={22} aria-hidden /></Tool>
              <Tool name="create.edit-button" label={t('uiQEdit')} onClick={() => setEditing(true)} testId="q-edit"><PencilSimpleLine size={22} aria-hidden /></Tool>
            </div>
            {pool.length > 0 && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-sm font-bold text-muted"><span data-name="create.more-label">{t('uiQMore')}</span><button type="button" data-name="create.bank-all-button" onClick={() => setBank(true)} className="press font-black text-accent-text" data-testid="q-bank-all">{t('uiQBankAll')}</button></div>
                <div data-name="create.strip" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" data-testid="q-strip">
                  {pool.slice(0, 8).map((x) => (
                    <button key={x.id} type="button" data-name="create.strip-button" onClick={() => { haptic.select(); update((y) => replaceCurrent(y, x)); }} className="press w-[72%] shrink-0 rounded-(--radius-base) border border-white/10 bg-white/6 p-3 text-start text-sm font-bold">
                      <span className="line-clamp-2">{x.body}</span>
                      <span className="mt-1 line-clamp-1 block text-xs font-semibold text-muted">{x.options.join(' · ')}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
        {!editing && (
          <div className={`${PINNED} flex flex-col gap-2 pt-3`}>
            <Button name="create.next-button" variant="accent" disabled={picked == null} onClick={() => { sfx.next(); update(next); }}>{d.fixing ? t('uiCheckReturn') : d.index === total - 1 ? t('uiDone') : t('uiNext')}</Button>
            <div className="flex gap-2">
              <Button name="create.own-button" variant="text" icon="sparkles" className="!min-h-11 !w-auto flex-1" onClick={() => setOwn(true)}>{t('uiOwnQuestion')}</Button>
              {!d.fixing && d.index > 0 && <Button name="create.back-button" variant="text" className="!min-h-11 !w-auto flex-1" onClick={() => update(back)}>{t('uiBack')}</Button>}
            </div>
          </div>
        )}
        <BankSheet open={bank} onOpenChange={setBank} pool={pool} onPick={(x) => { update((y) => replaceCurrent(y, x)); setBank(false); haptic.select(); }} />
      </section>
    </Scene>
  );
}

/** The night scene around every step (decision 51: `name` is the registry name of the scene). */
/** idea 42: `ribbon` is the text on the gold ribbon while the person types the tree title; without it the ribbon names the owner */
function Scene({ name, owner, ribbon, ornaments, top, children }: { name: string; owner: string | null; ribbon?: string | undefined; ornaments: Ornament[]; top: ReactNode; children: ReactNode }) {
  return <><div aria-hidden className="top-scrim" /><NightScene name={name} testId="create-scene" bandClass="mt-3 h-[clamp(9rem,26vh,15rem)]" tree={{ ornaments, owner, ribbon, places: false }} top={top}>{children}</NightScene></>;
}

/** The step title (focused on every step) and its optional hint. */
function StepTitle({ ref, name, text, hint }: { ref: Ref<HTMLHeadingElement>; name: string; text: string; hint?: string | undefined }) {
  return (
    <div className="relative z-10 px-edge pt-2 text-center">
      <h1 ref={ref} data-name={`${name}-title`} tabIndex={-1} className="m-0 font-heading text-h2 leading-tight font-black text-snow outline-none">{text}</h1>
      {hint && <p data-name={`${name}-hint`} className="m-0 mt-1 text-sm font-bold text-snow/85">{hint}</p>}
    </div>
  );
}

function Tool({ name, label, onClick, disabled, testId, children }: { name: string; label: string; onClick: () => void; disabled?: boolean; testId?: string; children: ReactNode }) {
  return (
    <button type="button" data-name={name} onClick={onClick} disabled={disabled} data-testid={testId} className="press flex min-h-16 flex-col items-center justify-center gap-1 rounded-(--radius-base) border border-white/10 bg-white/6 px-2 py-2 text-center text-sm font-bold leading-tight disabled:opacity-40">
      <span className="text-accent-text">{children}</span>{label}
    </button>
  );
}

/** Edits the current question in place: the text up to 120 characters, each option up to 40 (the screen's width); it is then sent as the person's own. */
function Editor({ q, onCancel, onSave }: { q: Q; onCancel: () => void; onSave: (body: string, options: string[]) => void }) {
  const { t } = useI18n();
  const [body, setBody] = useState(q.body);
  const [opts, setOpts] = useState<string[]>([...q.options]);
  const ok = ownOk(body, opts);
  return (
    <div data-name="create.editor" className="flex flex-col gap-2" data-testid="q-editor">
      <label htmlFor="q-body" data-name="create.editor-body-label" className="flex justify-between text-sm font-bold text-muted"><span>{t('uiQEditBody')}</span><span className="tabular-nums">{[...body].length}/120</span></label>
      <textarea id="q-body" data-name="create.editor-body-input" value={body} maxLength={120} rows={3} onChange={(e) => setBody(e.target.value)} className="w-full resize-none rounded-(--radius-base) border border-accent/50 bg-black/25 p-3 font-heading text-lg font-black text-ink" />
      {opts.map((o, i) => (
        <input key={i} data-name="create.editor-option-input" aria-label={t('uiQEditOption', { n: i + 1 })} value={o} maxLength={40} onChange={(e) => setOpts((x) => x.map((y, j) => (j === i ? e.target.value : y)))} className="min-h-12 w-full rounded-(--radius-base) border border-white/15 bg-black/25 px-3 font-bold text-ink" />
      ))}
      <Button name="create.editor-save-button" variant="accent" disabled={!ok} onClick={() => onSave(body, opts)}>{t('uiQSave')}</Button>
      <Button name="create.editor-cancel-button" variant="text" onClick={onCancel}>{t('uiCancel')}</Button>
    </div>
  );
}

/** The whole pool of the topic with a search; a pick replaces the current question (owner decision 27). */
function BankSheet({ open, onOpenChange, pool, onPick }: { open: boolean; onOpenChange: (o: boolean) => void; pool: Q[]; onPick: (q: Q) => void }) {
  const { t } = useI18n();
  const [find, setFind] = useState('');
  const shown = useMemo(() => pool.filter((x) => x.body.toLowerCase().includes(find.trim().toLowerCase())), [pool, find]);
  return (
    <Sheet name="create.bank-sheet" open={open} onOpenChange={(o) => { if (!o) setFind(''); onOpenChange(o); }} title={t('uiQBank')}>
      <label data-name="create.bank-search" className="flex min-h-12 items-center gap-2 rounded-(--radius-base) bg-surface px-3">
        <MagnifyingGlass size={20} aria-hidden className="text-muted" />
        <input data-name="create.bank-search-input" value={find} onChange={(e) => setFind(e.target.value)} placeholder={t('uiQSearch')} aria-label={t('uiQSearch')} className="min-w-0 flex-1 bg-transparent font-semibold outline-none" />
      </label>
      {shown.length === 0 ? <p data-name="create.bank-empty" className="m-0 text-center text-muted">{t('uiQNothing')}</p> : (
        <ul data-name="create.bank-list" className="m-0 flex flex-col gap-2 p-0" data-testid="q-bank-list">
          {shown.map((x) => (
            <li key={x.id} className="list-none">
              <button type="button" data-name="create.bank-item-button" onClick={() => onPick(x)} className="press w-full rounded-(--radius-base) bg-surface p-3 text-start">
                <span className="block font-bold">{x.body}</span>
                <span className="mt-1 block text-xs text-muted">{x.options.join(' · ')}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}

/** Quick mode's own card on the topic screen (idea 1): full width above the topics, a bolt and "8 questions · 90 seconds". */
function QuickCard({ taken, isNew, onPick }: { taken: boolean; isNew: boolean; onPick: () => void }) {
  const { t } = useI18n();
  return (
    <button type="button" data-name="create.quick-button" data-testid="topic-quick" disabled={taken} onClick={onPick}
      className="glass-panel glass-panel-strong press flex min-h-20 w-full items-center gap-3 border-2 border-accent/60 p-3 text-start disabled:opacity-60">
      <span aria-hidden className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-accent/25 text-[2rem] leading-none">⚡</span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-center gap-2">
          <span data-name="create.quick-name" className="font-heading text-lg leading-tight font-black">{t('uiTopicQuick')}</span>
          {taken ? <span data-name="create.quick-taken-badge" className="shrink-0 whitespace-nowrap rounded-full bg-primary px-1.5 text-[0.625rem] font-bold text-primary-ink">{t('uiTopicTaken')}</span>
            : isNew && <span data-name="create.quick-new-badge" className="shrink-0 whitespace-nowrap rounded-full bg-accent px-1.5 text-[0.625rem] font-bold text-accent-ink">{t('uiNewBadge')}</span>}
        </span>
        <span data-name="create.quick-desc" className="text-sm leading-snug font-bold text-muted">{t('uiTopicDescQuick')}</span>
      </span>
    </button>
  );
}
