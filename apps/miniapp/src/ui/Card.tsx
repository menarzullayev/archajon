import type { HTMLAttributes } from 'react';

/** Flat surface card: 12 px radius, no shadow in dark (the style is flat); `tone="raised"` for a card on a card. */
export function Card({ tone = 'surface', className = '', ...p }: HTMLAttributes<HTMLDivElement> & { tone?: 'surface' | 'raised' | 'outline' }) {
  const t = tone === 'raised' ? 'bg-surface-2' : tone === 'outline' ? 'border border-line bg-transparent' : 'bg-surface shadow-card';
  return <div {...p} className={`rounded-(--radius-base) p-4 ${t} ${className}`} />;
}
