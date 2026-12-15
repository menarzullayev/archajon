import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useBar } from './Shell.tsx';

/** Title, optional hint, content, and the primary action pinned to the bottom (390x844 Mini App layout).
 *  `art` is hero illustration above the title (centred layout); `align="center"` is for hero/result screens; `step` shrinks the title to a counter ("3 / 10") under the progress dots. */
export function Screen({ title, hint, children, footer, art, align = 'start', step = false }: { title: string; hint?: string; children?: ReactNode; footer?: ReactNode; art?: ReactNode; align?: 'start' | 'center'; step?: boolean }) {
  const h1 = useRef<HTMLHeadingElement>(null);
  const { slot } = useBar();
  useEffect(() => { h1.current?.focus(); }, [title, slot]); // a screen change moves focus to its title for screen readers
  const center = align === 'center';
  const heading = <h1 ref={h1} tabIndex={-1} className={step ? 'line-clamp-2 flex-1 text-center text-sm font-semibold tracking-wide text-muted outline-none' : 'line-clamp-2 text-h1 leading-tight outline-none'}>{title}</h1>;
  return (
    <>
      <div key={title} className={`page-in flex flex-1 flex-col gap-3 pt-4 ${center ? 'items-center text-center' : ''}`}>
        {art}
        {slot ? null : heading}
        {hint && <p className="m-0 text-muted">{hint}</p>}
        {children}
      </div>
      {slot && createPortal(heading, slot)}
      {footer && <div className="pb-safe sticky bottom-0 flex flex-col gap-2 bg-bg pt-4 pb-1">{footer}</div>}
    </>
  );
}
