import * as RadixProgress from '@radix-ui/react-progress';

/** Ornament-dot progress for the question flow: filled gold = done, ringed = current, teal = to do. Exposed as one progressbar. */
export function DotProgress({ value, max, label, name }: { value: number; max: number; label: string; name?: string | undefined }) {
  return (
    <RadixProgress.Root data-name={name} value={value} max={max} getValueLabel={(v, m) => `${v}/${m}`} aria-label={label} className="-order-2 flex items-center justify-center gap-2.5 py-1">
      {Array.from({ length: max }, (_, i) => {
        const done = i < value - 1, current = i === value - 1;
        return <span key={i} aria-hidden className={`h-3 w-3 rounded-full transition-all duration-300 ${done ? 'bg-accent' : current ? 'scale-125 border-2 border-accent bg-transparent' : 'bg-primary opacity-60'}`} />;
      })}
    </RadixProgress.Root>
  );
}

/** Thin bar variant. */
export function BarProgress({ value, max, label, name }: { value: number; max: number; label: string; name?: string | undefined }) {
  return (
    <RadixProgress.Root data-name={name} value={value} max={max} aria-label={label} className="h-2 overflow-hidden rounded-full bg-surface-2">
      <RadixProgress.Indicator className="progress-fill h-full rounded-full bg-accent" style={{ width: `${(value / max) * 100}%` }} />
    </RadixProgress.Root>
  );
}

/** Score ring (0-100 %), gold on teal, with the percentage in the middle. */
export function Ring({ percent, size = 64, name }: { percent: number; size?: number; name?: string | undefined }) {
  const r = 26, c = 2 * Math.PI * r;
  return (
    <svg data-name={name} viewBox="0 0 64 64" width={size} height={size} aria-hidden>
      <circle cx="32" cy="32" r={r} fill="none" stroke="var(--c-primary)" strokeOpacity=".45" strokeWidth="6" />
      <circle cx="32" cy="32" r={r} fill="none" stroke="var(--c-accent)" strokeWidth="6" strokeLinecap="round" strokeDasharray={`${(c * percent) / 100} ${c}`} transform="rotate(-90 32 32)" />
      <text x="32" y="37" textAnchor="middle" fontSize="15" fontWeight="700" fill="var(--c-accent-text)" fontFamily="var(--font-heading)">{percent}%</text>
    </svg>
  );
}
