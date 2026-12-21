import * as Checkbox from '@radix-ui/react-checkbox';
import { Radio } from './Radio.tsx';
import type { ReactNode } from 'react';

const LETTERS = 'ABCDEFGH';

/** A choice row (Radix radio item): letter badge, text, gold border when picked. `mark` shows the right/wrong result state. */
export function Option({ value, index, emoji, children, mark, name }: { value: string; index?: number; emoji?: string | undefined; children: ReactNode; mark?: 'right' | 'wrong'; name?: string | undefined }) {
  return (
    <Radio.Item value={value} data-name={name} className={`press flex min-h-option w-full items-center gap-3 rounded-(--radius-base) border bg-surface px-4 py-2 text-start text-lg ${mark === 'right' ? 'border-success' : mark === 'wrong' ? 'border-danger' : 'border-primary'} data-[state=checked]:border-2 data-[state=checked]:border-accent data-[state=checked]:bg-surface-2`}>
      {index !== undefined && <span aria-hidden className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-heading font-bold ${emoji ? 'bg-accent/15 text-xl' : 'bg-primary text-base text-primary-ink'}`}>{emoji ?? LETTERS[index] ?? index + 1}</span>}
      <span className="min-w-0 flex-1">{children}</span>
    </Radio.Item>
  );
}

/** A compact single-choice row with a check mark at the end (language, age). `glass`: the night glass row with a gold border when picked (decision 36). */
export function ChoiceRow({ value, leading, children, badge, compact = false, glass = false, name, className }: { value: string; leading?: ReactNode; children: ReactNode; badge?: ReactNode; compact?: boolean; glass?: boolean; name?: string | undefined; className?: string | undefined }) {
  const size = compact ? 'relative min-h-12 gap-2 px-2 text-base' : 'min-h-option gap-3 px-4 text-lg';
  const look = glass ? 'glass-panel glass-pick' : 'rounded-(--radius-base) border-2 border-transparent bg-surface data-[state=checked]:border-accent data-[state=checked]:bg-surface-2';
  return (
    <Radio.Item value={value} data-name={name} className={`press flex w-full items-center py-2 text-start ${size} ${look} ${className ?? ''}`}>
      {leading}
      <span className={`flex min-w-0 flex-1 items-center gap-x-2 gap-y-1 ${compact ? 'flex-nowrap whitespace-nowrap' : 'flex-wrap'}`}>{children}{badge}</span>
      <Radio.Indicator aria-hidden className={compact ? 'absolute end-1 top-1 grid h-4 w-4 place-items-center rounded-full bg-accent text-accent-ink' : 'text-accent-text'}><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={compact ? 'h-3 w-3' : undefined}><path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm-4 9.200 2.800 2.800L16 9.500" /></svg></Radio.Indicator>
    </Radio.Item>
  );
}

/** Text input, 56 px, labelled; the label is real text, the hint is tied with aria-describedby. */
export function Field({ id, label, hint, counter, name, ...p }: { id: string; label: string; hint?: string; counter?: string; name?: string | undefined } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'name'>) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} data-name={name && `${name}-label`} className="font-semibold">{label}</label>
      <input id={id} aria-describedby={hint ? `${id}-hint` : undefined} {...p} data-name={name} className="min-h-(--size-input) w-full rounded-(--radius-base) border border-primary bg-surface px-4 text-lg outline-none focus-visible:border-accent disabled:opacity-60 aria-[invalid=true]:border-danger" />
      {(hint || counter) && <div className="flex justify-between gap-3 text-sm text-muted">{hint && <span id={`${id}-hint`} data-name={name && `${name}-hint`}>{hint}</span>}{counter && <span aria-hidden className="ms-auto">{counter}</span>}</div>}
    </div>
  );
}

/** Gold check box (Radix Checkbox): 28 px box inside a 48 px row, `children` is the label text. */
export function CheckRow({ id, checked, onChange, children, card = false, trailing, name }: { id: string; checked: boolean; onChange: (v: boolean) => void; children: ReactNode; card?: boolean; trailing?: ReactNode; name?: string | undefined }) {
  return (
    <div onClick={card ? (e) => { if (!(e.target as HTMLElement).closest('a,button,label')) onChange(!checked); } : undefined} className={`flex min-h-12 items-start gap-3 ${card ? 'press cursor-pointer rounded-(--radius-base) bg-surface p-3' : ''}`}>
      <Checkbox.Root id={id} data-name={name} checked={checked} onCheckedChange={(v) => onChange(v === true)} className="press mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border-2 border-accent data-[state=checked]:bg-accent">
        <Checkbox.Indicator className="pop-in flex text-accent-ink"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m5 12.500 4.500 4.500L19 7.500" /></svg></Checkbox.Indicator>
      </Checkbox.Root>
      <label htmlFor={id} className="min-w-0 flex-1 pt-0.5">{children}</label>
      {trailing}
    </div>
  );
}
