import type { ButtonHTMLAttributes } from 'react';
import { haptic } from '../telegram/index.ts';

type Variant = 'primary' | 'accent' | 'ghost';
const styles: Record<Variant, string> = {
  primary: 'bg-primary text-primary-ink',
  accent: 'bg-accent text-accent-ink',
  ghost: 'bg-surface-2 text-ink border border-line',
};

export function Button({ variant = 'primary', className = '', onClick, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      {...p}
      onClick={(e) => { haptic.impact('light'); onClick?.(e); }}
      className={`min-h-12 w-full rounded-(--radius-base) px-5 font-heading text-base font-semibold transition-transform duration-200 active:scale-[0.97] disabled:opacity-45 ${styles[variant]} ${className}`}
    />
  );
}
