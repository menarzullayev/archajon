import '../styles/lazy.css';
import { useEffect, useRef, useState } from 'react';
import { sfx } from '../audio/sfx.ts';
import { useI18n } from '../i18n/index.tsx';
import { haptic } from '../telegram/index.ts';
import { Button } from '../ui/Button.tsx';
import { Confetti } from '../ui/art.tsx';
import { Screen } from '../ui/Screen.tsx';
import { Named } from '../ui/Named.tsx';

const OPEN_MS = 1500;   // the lid flies, the score rises out of the box; then the full result

/** The friend's result comes in a gift box (idea 27): a tap on the box or the button lifts the lid and the score rises out of it. With reduced motion the result opens at once. */
export function GiftReveal({ owner, score, total = 10, onDone }: { owner: string; score: number; total?: number; onDone: () => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const done = useRef(onDone); done.current = onDone;
  useEffect(() => {
    if (!open) return undefined;
    const id = window.setTimeout(() => done.current(), OPEN_MS);
    return () => window.clearTimeout(id);
  }, [open]);
  const lift = () => {
    if (open) { onDone(); return; }   // a second tap does not wait for the animation
    haptic.notify('success'); sfx.chime(); sfx.sparkle();
    if (typeof window.matchMedia !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) onDone(); else setOpen(true);
  };
  return (
    <Screen name="guess-gift-box" align="center" title={t('uiBoxTitle')} hint={t('uiBoxHint', { name: owner })} hintNode={<Named text={t('uiBoxHint', { name: owner })} names={[owner]} />}
      footer={<Button name="guess-gift-box.open-button" variant="accent" icon="sparkles" onClick={lift}>{t('uiBoxOpen')}</Button>}>
      <button type="button" tabIndex={-1} aria-hidden data-name="guess-gift-box.box" data-open={open} onClick={lift} className="gift-box relative my-auto w-full max-w-xs self-center border-0 bg-transparent p-0">
        {open && <Confetti />}
        <svg viewBox="0 0 240 260" className="relative block w-full overflow-visible">
          <defs>
            <radialGradient id="gift-light" cx="50%" cy="50%" r="50%"><stop offset="0" stopColor="#ffe7a0" stopOpacity="0.95" /><stop offset="0.45" stopColor="var(--c-accent)" stopOpacity="0.45" /><stop offset="1" stopColor="var(--c-accent)" stopOpacity="0" /></radialGradient>
            <linearGradient id="gift-side" x1="0" x2="1"><stop offset="0" stopColor="#1f8a83" /><stop offset="0.55" stopColor="#12645f" /><stop offset="1" stopColor="#0a4441" /></linearGradient>
            <linearGradient id="gift-ribbon" x1="0" x2="1"><stop offset="0" stopColor="#ffe08a" /><stop offset="1" stopColor="#e0961c" /></linearGradient>
          </defs>
          <circle className="gift-halo" cx="120" cy="150" r="118" fill="url(#gift-light)" />
          <ellipse cx="120" cy="246" rx="86" ry="10" fill="#011414" opacity=".55" />
          <g className="gift-score">
            <circle cx="120" cy="130" r="42" fill="var(--c-accent)" stroke="#ffe08a" strokeWidth="4" />
            <text x="120" y="142" textAnchor="middle" fontSize="32" fontWeight="900" fontFamily="var(--font-heading)" fill="var(--c-accent-contrast)">{open ? `${score}/${total}` : ''}</text>
          </g>
          <rect x="44" y="134" width="152" height="110" rx="14" fill="url(#gift-side)" />
          <rect x="106" y="134" width="28" height="110" fill="url(#gift-ribbon)" />
          <path d="M66 172l4.500 9 9.500 1.200-7 6.600 1.800 9.500-8.800-4.700-8.800 4.700 1.800-9.500-7-6.600 9.500-1.200ZM170 198l3.600 7.200 7.600 1-5.600 5.300 1.400 7.600-7-3.800-7 3.800 1.400-7.600-5.600-5.300 7.600-1Z" fill="#fff" opacity=".16" />
          <g className="gift-lid">
            <rect x="34" y="104" width="172" height="38" rx="12" fill="#2aa79f" />
            <rect x="34" y="104" width="172" height="38" rx="12" fill="url(#gift-side)" opacity=".35" />
            <rect x="104" y="104" width="32" height="38" fill="url(#gift-ribbon)" />
            <path d="M120 104C96 66 58 66 62 88c3 16 36 18 58 16ZM120 104c24-38 62-38 58-16-3 16-36 18-58 16Z" fill="url(#gift-ribbon)" stroke="#c4821c" strokeWidth="2" strokeLinejoin="round" />
            <circle cx="120" cy="102" r="11" fill="#ffe08a" stroke="#c4821c" strokeWidth="2" />
          </g>
        </svg>
      </button>
    </Screen>
  );
}
