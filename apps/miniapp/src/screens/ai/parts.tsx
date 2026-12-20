import { useEffect, useState } from 'react';

/** A row of pill toggles (Stitch 58/61: Kimga, Ohang, Uslub). `optional` lets the same pill be tapped again to clear the choice. */
export function ChipGroup({ name, label, options, value, onChange, optional = true }: { name: string; label?: string; options: readonly { value: string; label: string }[]; value: string; onChange: (v: string) => void; optional?: boolean }) {
  return (
    <div role="group" aria-label={label ?? name} data-name={name} className="flex flex-col gap-2">
      {label && <p data-name={`${name}-label`} className="m-0 text-sm font-semibold text-muted">{label}</p>}
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = value === o.value;
          return (
            <button key={o.value} type="button" data-name={`${name}-${o.value}`} aria-pressed={on} onClick={() => onChange(on && optional ? '' : o.value)}
              className={`press min-h-8 rounded-full border px-4 py-1 text-sm font-semibold ${on ? 'border-accent bg-accent text-accent-ink' : 'border-line bg-surface-2 text-ink'}`}>{o.label}</button>
          );
        })}
      </div>
    </div>
  );
}

/** Seconds since `since`, ticking once a second while `active`. Measured from the server's createdAt, so the count is real even though the API gives no percent. */
export function useElapsed(since: string, active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return Math.max(0, Math.floor((now - Date.parse(since)) / 1000));
}

/** Indeterminate bar: the API reports states, not progress, so no fake percentage. */
export function IndeterminateBar({ name, label }: { name: string; label: string }) {
  return (
    <div role="progressbar" aria-label={label} data-name={name} className="relative h-2 w-full overflow-hidden rounded-full bg-surface-2">
      <div className="absolute inset-y-0 start-0 w-2/5 animate-pulse rounded-full bg-accent" />
    </div>
  );
}
