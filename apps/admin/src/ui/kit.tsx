import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { ApiFailure, codeOf } from '../api/errors.ts';
import type { Risk } from '../api/admin.ts';
import { useI18n } from '../i18n/index.tsx';

type Variant = 'primary' | 'accent' | 'ghost' | 'danger';
const V: Record<Variant, string> = {
  primary: 'bg-primary text-primary-ink', accent: 'bg-accent text-accent-ink', ghost: 'bg-surface-2 text-ink border border-line', danger: 'bg-danger text-primary-ink',
};
export function Button({ variant = 'primary', className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button type="button" {...p} className={`min-h-12 rounded-(--radius-base) px-4 font-heading text-base font-semibold disabled:opacity-45 md:min-h-10 ${V[variant]} ${className}`} />;
}
const field = 'min-h-12 w-full rounded-(--radius-base) border border-line bg-surface px-3 text-ink md:min-h-10';
export function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return <div className="flex flex-col gap-1"><label htmlFor={id} className="text-sm text-muted">{label}</label>{children(id)}</div>;
}
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={`${field} ${p.className ?? ''}`} />;
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={`${field} ${p.className ?? ''}`} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={`${field} min-h-24 py-2 ${p.className ?? ''}`} />;
export const Card = ({ title, children, className = '' }: { title?: string; children: ReactNode; className?: string }) => (
  <section className={`flex flex-col gap-3 rounded-(--radius-base) border border-line bg-surface p-4 ${className}`}>{title && <h2 className="text-lg">{title}</h2>}{children}</section>
);
export const Row = ({ children }: { children: ReactNode }) => <div className="flex flex-wrap items-end gap-3">{children}</div>;
export function Badge({ tone = 'muted', children }: { tone?: 'muted' | 'ok' | 'warn' | 'bad'; children: ReactNode }) {
  const c = { muted: 'bg-surface-2 text-muted', ok: 'bg-primary text-primary-ink', warn: 'bg-accent text-accent-ink', bad: 'bg-danger text-primary-ink' }[tone];
  return <span className={`inline-block rounded-full px-2 py-0.5 text-sm font-semibold ${c}`}>{children}</span>;
}
export function RiskBadge({ risk }: { risk: Risk }) {
  const { t } = useI18n();
  return <Badge tone={risk === 'high' ? 'bad' : risk === 'medium' ? 'warn' : 'muted'}>{t(`risk_${risk}`)}</Badge>;
}

export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: { id: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-2 overflow-x-auto pb-1">
      {tabs.map((x) => (
        <button key={x.id} role="tab" aria-selected={x.id === value} type="button" onClick={() => onChange(x.id)}
          className={`min-h-12 shrink-0 rounded-(--radius-base) px-4 font-semibold md:min-h-10 ${x.id === value ? 'bg-primary text-primary-ink' : 'bg-surface-2 text-ink'}`}>{x.label}</button>
      ))}
    </div>
  );
}

export interface Col<R> { h: string; c: (r: R) => ReactNode }
/** One DOM for both layouts: a table from 768px up, stacked labelled cards below (see .rt in index.css). */
export function Table<R>({ rows, cols, rowKey }: { rows: R[]; cols: Col<R>[]; rowKey: (r: R) => string | number }) {
  return (
    <table className="rt w-full border-collapse text-left">
      <thead><tr>{cols.map((c) => <th key={c.h} scope="col" className="border-b border-line px-2 py-2 text-sm text-muted">{c.h}</th>)}</tr></thead>
      <tbody>{rows.map((r) => <tr key={rowKey(r)}>{cols.map((c) => <td key={c.h} data-label={c.h} className="border-b border-line px-2 py-2 align-top">{c.c(r)}</td>)}</tr>)}</tbody>
    </table>
  );
}

export function Loading() {
  const { t } = useI18n();
  return <div role="status" aria-busy="true" aria-label={t('loading')} className="flex flex-col gap-3 py-4">{[0, 1, 2].map((i) => <div key={i} className="shimmer h-12 rounded-(--radius-base) bg-surface-2" />)}</div>;
}
export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t, err } = useI18n();
  const code = codeOf(error);
  const offline = code === 'NETWORK';
  return (
    <div role="alert" className="flex flex-col items-start gap-3 rounded-(--radius-base) border border-danger bg-surface p-4">
      <strong className="font-heading">{offline ? t('offlineTitle') : t('errorTitle')}</strong>
      <span>{offline ? t('offlineBody') : err(code)}</span>
      {onRetry && <Button variant="ghost" onClick={onRetry}>{t('retry')}</Button>}
    </div>
  );
}
export const Empty = ({ text }: { text?: string }) => { const { t } = useI18n(); return <p className="m-0 rounded-(--radius-base) border border-line bg-surface p-4 text-center text-muted">{text ?? t('empty')}</p>; };

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const { t } = useI18n();
  useEffect(() => {
    ref.current?.focus();
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 md:items-center">
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className="flex max-h-[90vh] w-full flex-col gap-3 overflow-y-auto rounded-t-2xl border border-line bg-bg p-4 pb-safe md:max-w-lg md:rounded-(--radius-base)">
        <div className="flex items-center justify-between gap-3"><h2 className="text-xl">{title}</h2><Button variant="ghost" aria-label={t('close')} onClick={onClose}>✕</Button></div>
        {children}
      </div>
    </div>
  );
}

/** "Load more" list state: the server limit grows by `step` (admin actions take `limit`, no cursor yet: UI-GAPS), or the client slices a full list. */
export function usePage(step = 20, max = 100) {
  const [limit, setLimit] = useState(step);
  return { limit, more: () => setLimit((l) => Math.min(max, l + step)), canMore: (n: number) => n >= limit && limit < max };
}
export function MoreButton({ shown, can, onMore }: { shown: number; can: boolean; onMore: () => void }) {
  const { t } = useI18n();
  return <div className="flex items-center justify-between gap-3 text-sm text-muted"><span>{t('shown', { n: shown })}</span>{can && <Button variant="ghost" onClick={onMore}>{t('more')}</Button>}</div>;
}
export const fmt = (d: unknown) => (typeof d === 'string' && d ? new Date(d).toLocaleString() : '—');
export { ApiFailure };

/** Rows of an action whose row shape the API does not type (revenue report): columns from the first row's keys. */
export function AutoTable({ rows }: { rows: Record<string, unknown>[] }) {
  if (rows.length === 0) return <Empty />;
  const keys = Object.keys(rows[0]!);
  return <Table<Record<string, unknown>> rows={rows} rowKey={(r) => JSON.stringify(r)} cols={keys.map((k) => ({ h: k, c: (r) => (typeof r[k] === 'object' ? JSON.stringify(r[k]) : String(r[k] ?? '—')) }))} />;
}
