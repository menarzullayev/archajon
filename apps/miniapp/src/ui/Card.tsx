import type { HTMLAttributes } from 'react';

/** Flat surface card: 12 px radius, no shadow in dark (the style is flat); `tone="raised"` for a card on a card. */
export function Card({ tone = 'surface', className = '', name, ...p }: HTMLAttributes<HTMLDivElement> & { tone?: 'surface' | 'raised' | 'outline'; name?: string | undefined }) {
  const t = tone === 'raised' ? 'bg-surface-2' : tone === 'outline' ? 'border border-line bg-transparent' : 'bg-surface shadow-card';
  return <div {...p} data-name={name} className={`rounded-(--radius-base) p-4 ${t} ${className}`} />;
}
