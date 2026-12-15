import type { ReactNode } from 'react';

/** Title, optional hint, content, and the primary action pinned to the bottom (390x844 Mini App layout). */
export function Screen({ title, hint, children, footer }: { title: string; hint?: string; children?: ReactNode; footer?: ReactNode }) {
  return (
    <>
      <div className="flex flex-1 flex-col gap-3 pt-4">
        <h1 className="text-3xl leading-tight">{title}</h1>
        {hint && <p className="text-muted">{hint}</p>}
        {children}
      </div>
      {footer && <div className="sticky bottom-0 flex flex-col gap-2 pt-4">{footer}</div>}
    </>
  );
}
