import type { ReactNode } from 'react';
import { Icon, type IconName } from './icons.tsx';

/** Small pill: topic tags, score and streak badges. `tone` picks the colour pair; all pairs are AA on their own background. */
export function Chip({ children, icon, tone = 'plain', className = '', name }: { children: ReactNode; icon?: IconName; tone?: 'plain' | 'gold' | 'success'; className?: string; name?: string | undefined }) {
  const t = tone === 'gold' ? 'bg-accent text-accent-ink' : tone === 'success' ? 'border border-success bg-surface text-ink' : 'border border-line bg-surface-2 text-ink';
  return (
    <span data-name={name} className={`inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold ${t} ${className}`}>
      {icon && <Icon name={icon} size={16} className={tone === 'gold' ? '' : 'text-accent-text'} />}
      <span className="min-w-0 truncate">{children}</span>
    </span>
  );
}
