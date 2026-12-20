import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { haptic } from '../telegram/index.ts';
import { Icon, type IconName } from './icons.tsx';

export type ButtonVariant = 'primary' | 'accent' | 'ghost' | 'text';
// accent = the one gold call to action per screen; primary = teal fill; ghost = teal outline; text = quiet link-style action
const styles: Record<ButtonVariant, string> = {
  accent: 'bg-accent text-accent-ink disabled:bg-surface-2 disabled:text-muted',
  primary: 'bg-primary text-primary-ink disabled:bg-surface-2 disabled:text-muted',
  ghost: 'border border-primary bg-transparent text-ink',
  text: 'min-h-12 bg-transparent text-muted font-semibold',
};

/** `busy`: the action is in flight: disabled (no double taps), a spinner replaces the icon, and screen readers hear aria-busy. */
export function Button({ variant = 'primary', icon, trailing, busy, className = '', onClick, children, name, ...p }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'name'> & { variant?: ButtonVariant; icon?: IconName; trailing?: IconName; busy?: boolean; children?: ReactNode; name?: string | undefined }) {
  return (
    <button
      {...p}
      data-name={name}   // decision 51: the registry name (docs/COMPONENTS.md)
      disabled={p.disabled || busy}
      aria-busy={busy || undefined}
      data-variant={variant}
      onClick={(e) => { haptic.impact('light'); onClick?.(e); }}
      className={`press inline-flex w-full items-center justify-center gap-2 rounded-(--radius-base) px-5 font-heading text-base font-bold ${variant === 'text' ? '' : 'min-h-button'} disabled:cursor-not-allowed ${styles[variant]} ${className}`}
    >
      {busy ? <span aria-hidden data-testid="spinner" className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent" /> : icon && <Icon name={icon} size={20} />}
      <span className="min-w-0 text-center">{children}</span>
      {trailing && <Icon name={trailing} size={20} />}
    </button>
  );
}

/** 48 px round icon-only button (back, close, theme, sound). `label` is the accessible name. */
export function IconButton({ icon, label, className = '', onClick, name, ...p }: { icon: IconName; label: string; name?: string | undefined } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'name'>) {
  return (
    <button type="button" {...p} data-name={name} aria-label={label} title={label} onClick={(e) => { haptic.select(); onClick?.(e); }}
      className={`press inline-flex h-12 w-12 items-center justify-center rounded-full bg-surface text-ink ${className}`}>
      <Icon name={icon} />
    </button>
  );
}
