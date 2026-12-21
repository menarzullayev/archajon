import { Radio } from './Radio.tsx';
import { haptic } from '../telegram/index.ts';
import { Card } from './Card.tsx';
import { Chip } from './Chip.tsx';
import { Option } from './Option.tsx';
import { DotProgress } from './Progress.tsx';

/** Dots + question card + lettered options: shared by creating a tree and guessing one (Stitch 14 / 25). */
export function Question({ name, n, total, label, chip, body, options, emojis, value, onPick }: { name: string; n: number; total: number; label: string; chip?: string | undefined; body: string; options: readonly string[]; emojis?: readonly string[] | null | undefined; value: number | null | undefined; onPick: (i: number) => void }) {
  // decision 51: `name` is the prefix (`create.question`); the parts are `<name>-progress`, `-card`, `-chip`, `-body`, `-options` and `-option-<i>`
  return (
    <>
      <DotProgress name={`${name}-progress`} value={n} max={total} label={label} />
      <Card name={`${name}-card`} className="flex flex-col items-start gap-3 p-5">
        {chip && <Chip name={`${name}-chip`}>{chip}</Chip>}
        <h2 data-name={`${name}-body`} className="text-h4 leading-snug">{body}</h2>
      </Card>
      <Radio.Root key={`${n}:${body}`} data-name={`${name}-options`} value={value == null ? '' : String(value)} onValueChange={(v) => { haptic.select(); onPick(Number(v)); }} aria-label={body} className="flex flex-col gap-2.5">
        {options.map((o, i) => <Option key={i} name={`${name}-option-${i}`} value={String(i)} index={i} emoji={emojis?.[i]}>{o}</Option>)}
      </Radio.Root>
    </>
  );
}
