import * as Radio from '@radix-ui/react-radio-group';
import { useState } from 'react';
import { ownOk } from '../flows/draft.ts';
import { useI18n } from '../i18n/index.tsx';
import { Button } from '../ui/Button.tsx';
import { ChoiceRow, Field } from '../ui/Option.tsx';
import { Sheet } from '../ui/Sheet.tsx';

/** Stitch 16: write your own question, four options, mark the right one. Replaces the current question of the draft. */
export function OwnQuestion({ open, onOpenChange, onUse }: { open: boolean; onOpenChange: (o: boolean) => void; onUse: (q: { body: string; options: string[]; correct: number }) => void }) {
  const { t } = useI18n();
  const [body, setBody] = useState('');
  const [options, setOptions] = useState(['', '', '', '']);
  const [correct, setCorrect] = useState(0);
  const ok = ownOk(body, options);
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={t('uiOwnQuestion')}>
      <Field id="own-body" label={t('uiOwnBody')} hint="5–200" value={body} maxLength={200} onChange={(e) => setBody(e.target.value)} />
      <Radio.Root value={String(correct)} onValueChange={(v) => setCorrect(Number(v))} aria-label={t('uiOwnCorrect')} className="flex flex-col gap-3">
        {options.map((o, i) => (
          <div key={i} className="flex flex-col gap-1.5">
            <Field id={`own-opt-${i}`} label={t('uiOwnOption', { n: i + 1 })} value={o} maxLength={100} onChange={(e) => setOptions(options.map((x, k) => (k === i ? e.target.value : x)))} />
            <ChoiceRow value={String(i)}>{t('uiOwnCorrect')}</ChoiceRow>
          </div>
        ))}
      </Radio.Root>
      {!ok && <p className="m-0 text-sm text-muted">{t('uiOwnInvalid')}</p>}
      <Button variant="accent" disabled={!ok} onClick={() => { onUse({ body, options, correct }); onOpenChange(false); }}>{t('uiOwnUse')}</Button>
    </Sheet>
  );
}
