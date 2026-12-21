import { useState, type CSSProperties } from 'react';
import type { Spot } from '../tree/tiers.ts';

/** The avatar's letter: the first character of the name, uppercase; one function for every avatar (decision 84). */
export const initialOf = (name: string): string => [...name.trim()][0]?.toUpperCase() ?? '?';

/** Flat-vector brand art, drawn here in the brand palette (CSS variables, so dark/light both work). Everything is aria-hidden: the screen text carries the meaning. */
const BAUBLE_FILLS = ['var(--c-accent)', 'var(--c-coral)', 'var(--c-snow)', 'var(--c-mint)'] as const;
const css = (o: Record<string, string | number>) => o as CSSProperties;

export function Star({ className = '', size = 44, name }: { className?: string; size?: number; name?: string | undefined }) {
  return (
    <svg data-name={name} viewBox="0 0 48 48" width={size} height={size} aria-hidden className={className}>
      <path d="M24 3l5.600 12.600 13.700 1.400-10.300 9.200 3 13.500L24 32.700 12.300 39.700l3-13.500L5 17l13.700-1.400L24 3Z" fill="var(--c-accent)" stroke="var(--c-accent)" strokeWidth="3" strokeLinejoin="round" />
    </svg>
  );
}

/** Where slot `n` hangs on the 2D tree (viewBox 240x300): golden-ratio spread, always inside the silhouette, stable per slot. */
export function baubleSpot(slot: number): { x: number; y: number } {
  const t = (((slot * 0.61803398875) % 1) + 1) % 1;
  const y = 82 + t * 150;
  const half = 14 + (y - 52) * 0.52;
  return { x: 120 + Math.cos(slot * 2.399963) * half * 0.78, y };
}

/** The same place as on the 3D tree: height and angle to the side, on the flat silhouette. */
const frontSpot = ({ f, a }: Spot) => { const y = 275 - f * 240; return { x: 120 + Math.sin(a) * (14 + (y - 52) * 0.52) * 0.85, y }; };

export interface TreeArtProps {
  /** One entry per hung bauble (the slot decides where it hangs). */
  slots?: readonly number[];
  /** Slot -> display name; the initial is printed on the ball (named baubles, Stitch 12). */
  names?: Readonly<Record<number, string>>;
  /** 0 pale and slim, 1 full colour (the tree grows with its friends). */
  life?: number;
  /** An emoji on the bauble instead of the first letter. */
  glyphs?: Readonly<Record<number, string>>;
  /** A fixed place instead of the slot's own (the person's answers while they make the tree). */
  spots?: Readonly<Record<number, Spot>>;
  /** Slot that has just arrived: it drops in with a swing. */
  newest?: number | undefined;
  /** Dashed empty bauble rings (the "your tree is waiting" look). */
  placeholders?: boolean;
  /** Play the grow-in / hang animations (always off when the user prefers reduced motion, by CSS). */
  animate?: boolean;
  className?: string;
  /** decision 51: the registry name, rendered as data-name. */
  name?: string | undefined;
}

export function TreeArt({ slots = [], names = {}, glyphs = {}, spots = {}, newest, life = 1, placeholders = false, animate = true, className = '', name }: TreeArtProps) {
  const a = animate ? 'grow-in' : '';
  return (
    <svg data-name={name} viewBox="0 0 240 300" aria-hidden className={className}>
      <defs>
        <radialGradient id="tree-halo" cx="50%" cy="42%" r="55%"><stop offset="0" stopColor="var(--c-glow)" /><stop offset="1" stopColor="var(--c-glow)" stopOpacity="0" /></radialGradient>
      </defs>
      <ellipse cx="120" cy="140" rx="118" ry="128" fill="url(#tree-halo)" />
      <ellipse cx="120" cy="278" rx="64" ry="9" fill="var(--c-surface-2)" opacity=".9" />
      <g style={life < 1 ? { filter: `saturate(${(0.25 + 0.75 * life).toFixed(2)}) brightness(${(0.72 + 0.28 * life).toFixed(2)})`, transform: `translateX(120px) scaleX(${(0.76 + 0.24 * life).toFixed(3)}) translateX(-120px)` } : undefined}>
      <rect x="106" y="246" width="28" height="30" rx="5" fill="#6B4A3C" />
      <g className={a} style={css({ '--i': 0 })}><path d="M120 120 L218 252 Q224 262 210 262 H30 Q16 262 22 252 Z" fill="var(--c-primary)" stroke="var(--c-primary)" strokeWidth="10" strokeLinejoin="round" /></g>
      <g className={a} style={css({ '--i': 1 })}><path d="M120 76 L192 176 Q197 184 186 184 H54 Q43 184 48 176 Z" fill="var(--c-primary)" stroke="var(--c-primary)" strokeWidth="10" strokeLinejoin="round" /><path d="M70 160 Q120 178 170 160" fill="none" stroke="var(--c-mint)" strokeOpacity=".55" strokeWidth="4" strokeLinecap="round" /></g>
      <g className={a} style={css({ '--i': 2 })}><path d="M120 40 L168 112 Q172 119 163 119 H77 Q68 119 72 112 Z" fill="var(--c-primary)" stroke="var(--c-primary)" strokeWidth="10" strokeLinejoin="round" /><path d="M120 34 L148 76 Q134 70 120 78 Q106 70 92 76 Z" fill="var(--c-mint)" /></g>
      </g>
      <g className={animate ? 'grow-in' : ''} style={css({ '--i': 3 })}>
        <g className="star-breathe"><circle cx="120" cy="30" r="26" fill="var(--c-glow)" /></g>
        <path d="M120 10l5.600 12.200 13.200 1.400-9.900 8.900 2.900 13L120 38.400 108.200 45.500l2.900-13-9.900-8.900 13.200-1.400L120 10Z" fill="var(--c-accent)" stroke="var(--c-accent)" strokeWidth="3" strokeLinejoin="round" />
      </g>
      {placeholders && [0, 1, 2].map((i) => { const s = baubleSpot(i + 3); return <circle key={`p${i}`} cx={s.x} cy={s.y} r="11" fill="none" stroke={i === 1 ? 'var(--c-snow)' : 'var(--c-accent)'} strokeWidth="2.500" strokeDasharray="5 4" className="twinkle" style={css({ '--i': i })} />; })}
      {slots.map((slot, i) => {
        const s = spots[slot] ? frontSpot(spots[slot]) : baubleSpot(slot);
        const fresh = slot === newest;
        return (
          <g key={slot} className={animate ? 'bauble-hang' : ''} style={css({ '--i': fresh ? 0 : i })}>
            <g className="bauble-sway" style={css({ '--i': i })}>
              <circle cx={s.x} cy={s.y} r={fresh ? 15 : 13} fill={BAUBLE_FILLS[slot % BAUBLE_FILLS.length]} stroke="var(--c-bg)" strokeOpacity=".35" strokeWidth="1.500" />
              {glyphs[slot] ? <text x={s.x} y={s.y + 5.5} textAnchor="middle" fontSize="15" style={{ userSelect: 'none' }}>{glyphs[slot]}</text> : names[slot] ? <text x={s.x} y={s.y + 5} textAnchor="middle" fontSize="14" fontWeight="700" fontFamily="var(--font-heading)" fill="var(--c-accent-contrast)" style={{ userSelect: 'none' }}>{[...names[slot]!.trim()][0]?.toUpperCase()}</text> : <circle cx={s.x - 3.500} cy={s.y - 3.500} r="2.800" fill="#fff" opacity=".55" />}
            </g>
          </g>
        );
      })}
    </svg>
  );
}

/** A named bauble avatar (initial on a gold ball with a cap), as in the ornament sheet. `photo` (a Telegram photo the caller may show) replaces the ball; a photo that fails to load falls back to the ball. */
export function BaubleAvatar({ name, size = 48, slot = 0, regName, photo }: { name: string; size?: number; slot?: number; regName?: string | undefined; photo?: string | null | undefined }) {
  const fill = BAUBLE_FILLS[Math.abs(slot) % BAUBLE_FILLS.length];
  const [photoOk, setPhotoOk] = useState(true);
  if (photo && photoOk) {
    return <img data-name={regName} src={photo} alt="" width={size} height={size} referrerPolicy="no-referrer" onError={() => setPhotoOk(false)} className="inline-block shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />;
  }
  return (
    <span aria-hidden data-name={regName} className="relative inline-flex shrink-0 items-center justify-center rounded-full font-heading font-bold text-accent-ink" style={{ width: size, height: size, background: fill, fontSize: size * 0.42 }}>
      <span className="absolute -top-1.5 h-2 w-3.5 rounded-t-sm bg-mint" />
      {initialOf(name)}
    </span>
  );
}

const CONFETTI = ['var(--c-accent)', 'var(--c-coral)', 'var(--c-mint)', 'var(--c-snow)'] as const;
/** One-shot confetti burst (result screens). Pieces start invisible and fly out; removed entirely under reduced motion. */
export function Confetti({ count = 36 }: { count?: number }) {
  return (
    <div aria-hidden data-testid="confetti" className="pointer-events-none absolute inset-0 overflow-hidden">
      {Array.from({ length: count }, (_, i) => {
        const angle = (i / count) * Math.PI * 2 + (i % 3) * 0.2;
        const power = 110 + (i % 5) * 38;
        return (
          <span key={i} className="confetti-piece" style={css({
            width: 6 + (i % 3) * 3, height: i % 2 ? 6 + (i % 3) * 3 : 10, borderRadius: i % 3 === 0 ? 999 : 2, background: CONFETTI[i % CONFETTI.length]!,
            '--dx': `${Math.round(Math.cos(angle) * power)}px`, '--dy': `${Math.round(Math.sin(angle) * power * 0.9 + 120)}px`, '--rot': `${(i % 2 ? 1 : -1) * (180 + i * 23)}deg`, '--delay': `${(i % 6) * 0.03}s`,
          })} />
        );
      })}
    </div>
  );
}

/** Snow-covered tree with a moon and a string of lights: empty states, offline, errors. */
export function ScenePine({ className = '', mood = 'night', name }: { className?: string; mood?: 'night' | 'sleep'; name?: string | undefined }) {
  return (
    <svg data-name={name} viewBox="0 0 220 180" aria-hidden className={className}>
      <rect x="0" y="0" width="220" height="180" rx="20" fill="var(--c-surface)" />
      <path d="M170 28a15 15 0 1 0 0 28 12 12 0 0 1 0-28Z" fill="var(--c-accent)" />
      <circle cx="46" cy="40" r="2.500" fill="var(--c-snow)" className="twinkle" /><circle cx="78" cy="22" r="2" fill="var(--c-accent)" className="twinkle" style={css({ '--i': 1 })} /><circle cx="30" cy="78" r="2" fill="var(--c-snow)" className="twinkle" style={css({ '--i': 2 })} />
      <path d="M0 142 Q60 128 110 140 T220 136 V180 H0 Z" fill="var(--c-snow)" opacity=".92" />
      <rect x="104" y="124" width="12" height="20" rx="3" fill="#6B4A3C" />
      <path d="M110 34 L136 72 H124 L146 104 H130 L156 132 H64 L90 104 H74 L96 72 H84 Z" fill="var(--c-primary)" stroke="var(--c-primary)" strokeWidth="6" strokeLinejoin="round" />
      <path d="M110 30 L124 52 Q110 48 96 52 Z" fill="var(--c-mint)" /><path d="M82 100 Q110 92 138 100 L142 110 Q110 100 78 110 Z" fill="var(--c-mint)" opacity=".9" />
      {mood === 'night' && <path d="M122 146 q10 8 20 0 t20 0 t20 0" fill="none" stroke="var(--c-primary)" strokeWidth="2" />}
      {mood === 'night' && [130, 150, 170].map((x, i) => <circle key={x} cx={x} cy={150 + (i % 2) * 2} r="3.500" fill={BAUBLE_FILLS[i % 3]!} className="twinkle" style={css({ '--i': i })} />)}
    </svg>
  );
}

/** Trophy medal for the "top friend" result. */
export function TrophyArt({ className = '', name }: { className?: string; name?: string | undefined }) {
  return (
    <svg data-name={name} viewBox="0 0 120 120" aria-hidden className={className}>
      <circle cx="60" cy="60" r="56" fill="var(--c-glow)" />
      <circle cx="60" cy="60" r="44" fill="var(--c-primary)" stroke="var(--c-accent)" strokeWidth="4" />
      <path d="M44 38h32v22a16 16 0 0 1-32 0V38Zm0 4H34v4a10 10 0 0 0 10 10m32-14h10v4a10 10 0 0 1-10 10M60 76v8m-12 6h24" fill="none" stroke="var(--c-accent)" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="m60 46 3.200 6.500 7.200 1-5.200 5 1.200 7.100L60 62.200l-6.400 3.400 1.200-7.100-5.200-5 7.200-1L60 46Z" fill="var(--c-bg)" />
    </svg>
  );
}

/** The tiny tree used as the logo mark in the header. */
export function LogoMark({ size = 28, name }: { size?: number; name?: string | undefined }) {
  return (
    <svg data-name={name} viewBox="0 0 32 32" width={size} height={size} aria-hidden>
      <path d="M16 3 9 13h4l-5 8h5l-3 5h16l-3-5h5l-5-8h4L16 3Z" fill="var(--c-primary)" stroke="var(--c-accent)" strokeWidth="2" strokeLinejoin="round" />
      <circle cx="15" cy="12" r="1.500" fill="var(--c-accent)" /><circle cx="18" cy="19" r="1.500" fill="var(--c-coral)" />
    </svg>
  );
}
