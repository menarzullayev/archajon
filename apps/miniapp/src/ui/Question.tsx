import * as Radio from '@radix-ui/react-radio-group';
import { haptic } from '../telegram/index.ts';
import { Card } from './Card.tsx';
import { Chip } from './Chip.tsx';
import { Option } from './Option.tsx';
import { DotProgress } from './Progress.tsx';

/** Dots + question card + lettered options: shared by creating a tree and guessing one (Stitch 14 / 25). */
export function Question({ n, total, label, chip, body, options, value, onPick }: { n: number; total: number; label: string; chip?: string | undefined; body: string; options: readonly string[]; value: number | null | undefined; onPick: (i: number) => void }) {
  return (
    <>
      <DotProgress value={n} max={total} label={label} />
      <Card className="flex flex-col items-start gap-3 p-5">
        {chip && <Chip>{chip}</Chip>}
        <h2 className="text-h4 leading-snug">{body}</h2>
      </Card>
      <Radio.Root key={`${n}:${body}`} value={value == null ? '' : String(value)} onValueChange={(v) => { haptic.select(); onPick(Number(v)); }} aria-label={body} className="flex flex-col gap-2.5">
        {options.map((o, i) => <Option key={i} value={String(i)} index={i}>{o}</Option>)}
      </Radio.Root>
    </>
  );
}
