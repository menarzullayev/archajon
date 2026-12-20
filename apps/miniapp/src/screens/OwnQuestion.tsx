import * as Radio from '@radix-ui/react-radio-group';
import { useState } from 'react';
import { ownOk } from '../flows/draft.ts';
import { useI18n } from '../i18n/index.tsx';
import { Button } from '../ui/Button.tsx';
import { Screen } from '../ui/Screen.tsx';

const LETTERS = 'ABCD';

/** Stitch 16, full page inside the create flow: question text, four answer rows, the right one marked with its radio. Replaces the current question of the draft. */
export function OwnQuestion({ onBack, onUse }: { onBack: () => void; onUse: (q: { body: string; options: string[]; correct: number }) => void }) {
  const { t } = useI18n();
  const [body, setBody] = useState('');
  const [options, setOptions] = useState(['', '', '', '']);
  const [correct, setCorrect] = useState(0);
  const ok = ownOk(body, options);
  return (
    <Screen name="own-question" title={t('uiOwnPageTitle')} footer={<><Button name="own-question.save-button" variant="accent" disabled={!ok} onClick={() => onUse({ body, options, correct })}>{t('uiOwnSave')}</Button><Button name="own-question.cancel-button" variant="text" onClick={onBack}>{t('uiOwnCancel')}</Button></>}>
      <div className="flex w-full flex-col gap-5 text-start">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="own-body" data-name="own-question.body-label" className="font-semibold">{t('uiOwnBody')}</label>
          <textarea id="own-body" data-name="own-question.body-input" rows={4} maxLength={200} value={body} onChange={(e) => setBody(e.target.value)} className="min-h-32 w-full resize-none rounded-(--radius-base) border border-primary bg-surface p-4 text-lg outline-none focus-visible:border-accent" />
          <span aria-hidden data-name="own-question.body-counter" className="self-end text-sm text-muted">{[...body].length}/200</span>
        </div>
        <section className="flex flex-col gap-2">
          <h2 data-name="own-question.answers-title" className="m-0 font-heading text-h4 font-bold">{t('uiOwnAnswersTitle')}</h2>
          <Radio.Root value={String(correct)} onValueChange={(v) => setCorrect(Number(v))} aria-label={t('uiOwnCorrect')} className="flex flex-col gap-2.5">
            {options.map((o, i) => (
              <div key={i} className="flex min-h-12 items-center gap-3 rounded-(--radius-base) border border-line bg-surface px-3 has-[[data-state=checked]]:border-accent">
                <span aria-hidden className="w-5 text-center font-bold text-muted">{LETTERS[i]}</span>
                <input data-name="own-question.option-input" aria-label={t('uiOwnOption', { n: i + 1 })} value={o} maxLength={100} onChange={(e) => setOptions(options.map((x, k) => (k === i ? e.target.value : x)))} className="min-w-0 flex-1 bg-transparent py-2 text-lg outline-none" />
                <Radio.Item value={String(i)} data-name="own-question.correct-radio" aria-label={t('uiOwnMarkCorrect', { n: i + 1 })} className="press flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 border-muted data-[state=checked]:border-accent data-[state=checked]:bg-accent">
                  <Radio.Indicator aria-hidden className="h-2.5 w-2.5 rounded-full bg-accent-ink" />
                </Radio.Item>
              </div>
            ))}
          </Radio.Root>
        </section>
        {!ok && <p data-name="own-question.invalid-note" className="m-0 text-sm text-muted">{t('uiOwnInvalid')}</p>}
      </div>
    </Screen>
  );
}
