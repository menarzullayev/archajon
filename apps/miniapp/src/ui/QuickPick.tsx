import { haptic } from '../telegram/index.ts';
import { Card } from './Card.tsx';
import { DotProgress } from './Progress.tsx';
import { Radio } from './Radio.tsx';

/** Quick mode (idea 1): the question and two big picture cards side by side. A pick answers; the caller moves on by itself.
 *  Still a radio group, so the keyboard (arrows, space) and screen readers work as on the other questions.
 *  decision 51: `name` is the prefix; the parts are `<name>-progress`, `-card`, `-body`, `-options`, `-option-<i>`. */
export function QuickPick({ name, n, total, label, body, options, emojis, value, onPick }: {
  name: string; n: number; total: number; label: string; body: string; options: readonly string[]; emojis?: readonly string[] | null | undefined;
  value: number | null | undefined; onPick: (i: number) => void;
}) {
  return (
    <>
      <DotProgress name={`${name}-progress`} value={n} max={total} label={label} />
      <Card name={`${name}-card`} className="p-5 text-center">
        <h2 data-name={`${name}-body`} className="m-0 text-h4 leading-snug">{body}</h2>
      </Card>
      <Radio.Root key={`${n}:${body}`} data-name={`${name}-options`} value={value == null ? '' : String(value)} onValueChange={(v) => { haptic.select(); onPick(Number(v)); }} aria-label={body} className="grid grid-cols-2 gap-3">
        {options.map((o, i) => (
          <Radio.Item key={i} value={String(i)} data-name={`${name}-option-${i}`}
            className="quick-card press flex min-h-44 flex-col items-center justify-center gap-3 rounded-(--radius-dialog) border-2 border-white/15 bg-white/8 p-3 text-center backdrop-blur-md data-[state=checked]:border-accent data-[state=checked]:bg-accent/20">
            <span aria-hidden className="quick-art text-[64px] leading-none">{emojis?.[i] ?? (i === 0 ? '🅰️' : '🅱️')}</span>
            <span className="font-heading text-lg leading-tight font-black text-ink">{o}</span>
          </Radio.Item>
        ))}
      </Radio.Root>
    </>
  );
}
