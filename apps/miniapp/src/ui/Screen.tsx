import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { bindBottomButtons, nativeButtonAvailable, nativeButtonChosen, type BottomAction } from '../telegram/bottomButton.ts';
import { useBar } from './Shell.tsx';

/** True inside another Screen: its heading stays in the page as h2 and is not moved into the top bar (owner decision 96). */
export const InScreen = createContext(false);

/** Title, optional hint, content, and the primary action pinned to the bottom (390x844 Mini App layout).
 *  `art` is hero illustration above the title (centred layout); `align="center"` is for hero/result screens; `step` shrinks the title to a counter ("3 / 10") under the progress dots. */
export function Screen({ name, title, titleNode, hint, hintNode, children, footer, art, align = 'start', step = false, action, secondary }: { name?: string | undefined; title: string; titleNode?: ReactNode; hint?: string; hintNode?: ReactNode; children?: ReactNode; footer?: ReactNode; art?: ReactNode; align?: 'start' | 'center'; step?: boolean; action?: BottomAction; secondary?: BottomAction }) {
  const h1 = useRef<HTMLHeadingElement>(null);
  const { slot, tab } = useBar();
  // Settings can move the primary action into Telegram's own bottom button: then the pinned footer is not drawn (it is the fallback)
  const native = !!action && !tab && nativeButtonChosen() && nativeButtonAvailable();
  const act = useRef({ action, secondary });
  act.current = { action, secondary };
  const key = `${action?.label}|${action?.disabled}|${action?.busy}|${secondary?.label}|${secondary?.disabled}`;
  useEffect(() => {
    if (!native) return undefined;
    const a = act.current.action!;
    const s = act.current.secondary;
    return bindBottomButtons({ ...a, onClick: () => act.current.action?.onClick() }, s ? { ...s, onClick: () => act.current.secondary?.onClick() } : undefined);
  }, [native, key]);
  useEffect(() => { h1.current?.focus(); }, [title, slot]); // a screen change moves focus to its title for screen readers
  const center = align === 'center';
  // decision 51: `name` is the screen's prefix; the root is `<name>.screen`, the title `<name>.title`, the hint `<name>.hint`, the pinned footer `<name>.footer`
  const nested = useContext(InScreen);
  const Heading = (nested ? 'h2' : 'h1') as 'h1';
  const heading = <Heading ref={h1} tabIndex={-1} data-name={name && `${name}.title`} className={step ? 'line-clamp-2 flex-1 text-center text-sm font-semibold tracking-wide text-muted outline-none' : `${titleNode ? '' : 'line-clamp-2 '}text-h1 leading-tight outline-none`}>{titleNode ?? title}</Heading>;
  return (
    <InScreen.Provider value={true}>
      <div key={title} data-name={name && `${name}.screen`} className={`page-in flex flex-1 flex-col gap-3 pt-4 ${center ? 'items-center text-center' : ''}`}>
        {art}
        {slot && !nested ? null : heading}
        {hint && <p data-name={name && `${name}.hint`} className="m-0 text-muted">{hintNode ?? hint}</p>}
        {children}
      </div>
      {slot && !nested && createPortal(heading, slot)}
      {footer && !native && <div data-name={name && `${name}.footer`} className={tab ? 'flex flex-col gap-2 pt-4' : 'bleed-bar pb-safe sticky bottom-0 z-10 flex flex-col gap-2 pt-4 pb-1'}>{footer}</div>}
    </InScreen.Provider>
  );
}
