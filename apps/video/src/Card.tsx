import { useEffect, useState } from 'react';
import { AbsoluteFill, Audio, Img, continueRender, delayRender, interpolate, random, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { BRAND, CARD_LAYOUT, CARD_MARK, CARD_SHEET, PREVIEW_WORD, STYLE_LABELS, TEXTS, type CardDesignsProps, type CardFontsProps, type CardProps, type CardStyle } from './brand.js';

// ---- fonts: subsets of Noto (Latin, Cyrillic, Arabic) and the brand fonts live in public/fonts; the stacks fall back script by script ----
const FACES: Array<[string, string, string]> = [
  ['Noto Sans', 'noto-sans.woff2', '400 700'], ['Noto Serif', 'noto-serif.woff2', '400 700'], ['Noto Naskh Arabic', 'noto-naskh.woff2', '400 700'],
  ['Noto Sans Arabic', 'noto-sans-arabic.woff2', '400 700'], ['Pacifico', 'pacifico.woff2', '400'], ['Young Serif', 'young-serif.woff2', '400'], ['Alata', 'alata.woff2', '400'],
];
let fontsReady: Promise<unknown> | undefined;
const loadFonts = () => (fontsReady ??= Promise.all(FACES.map(async ([family, file, weight]) => {
  const face = await new FontFace(family, `url(${staticFile(`fonts/${file}`)})`, { weight }).load();
  document.fonts.add(face);
})));
const useFonts = () => {
  const [handle] = useState(() => delayRender('card fonts', { timeoutInMilliseconds: 60_000 }));
  useEffect(() => { loadFonts().then(() => continueRender(handle), () => continueRender(handle)); }, [handle]);
};

const NAME_FONT: Record<CardStyle, { family: string; weight: number; factor: number }> = {
  classic: { family: "'Young Serif', 'Noto Serif', 'Noto Naskh Arabic', serif", weight: 400, factor: 0.6 },
  script: { family: "'Pacifico', 'Noto Serif', 'Noto Naskh Arabic', cursive", weight: 400, factor: 0.66 },
  bold: { family: "'Alata', 'Noto Sans', 'Noto Sans Arabic', sans-serif", weight: 400, factor: 0.64 },
};
const WISH_FONT: Record<CardStyle, string> = {
  classic: "'Noto Serif', 'Noto Naskh Arabic', serif", script: "'Noto Serif', 'Noto Naskh Arabic', serif", bold: "'Noto Sans', 'Noto Sans Arabic', sans-serif",
};

/** The name on one line: as big as the column allows, never below 64 px. */
export const nameSize = (name: string, width: number, style: CardStyle): number => Math.max(64, Math.min(150, Math.floor(width / (NAME_FONT[style].factor * Math.max(1, [...name].length)))));
/** The wish: smaller when longer (a wish is up to 300 characters). */
export const wishSize = (wish: string, signed = false): number => { const n = [...wish].length; const s = n <= 90 ? 52 : n <= 130 ? 46 : n <= 180 ? 41 : n <= 240 ? 36 : 32; return signed ? s - 4 : s; };   // the sign-off needs a line more: the wish is a little smaller

/** A small fir tree (an emoji font cannot be counted on in the server's browser, so the 🎄 of the mark is drawn). */
const FirTree = ({ color }: { color: string }) => (
  <svg width="30" height="34" viewBox="0 0 30 34"><path d="M15 1 L24 12 H19 L27 22 H20 L28 31 H2 L10 22 H3 L11 12 H6 Z" fill={color} /><rect x="13" y="30" width="4" height="4" fill={color} /></svg>
);

const Sparkle = ({ x, y, size, opacity }: { x: number; y: number; size: number; opacity: number }) => (
  <svg width={size} height={size} viewBox="-10 -10 20 20" style={{ position: 'absolute', left: x - size / 2, top: y - size / 2, opacity }}>
    <path d="M0 -10 C1 -3 3 -1 10 0 C3 1 1 3 0 10 C-1 3 -3 1 -10 0 C-3 -1 -1 -3 0 -10Z" fill={BRAND.gold} />
  </svg>
);

/** The finished card on the 1024x1536 sheet. `t` is the frame for the animated clip; the still passes `animated=false` and shows everything at its end state. */
export const CardFace = ({ p, t, animated }: { p: CardProps; t: number; animated: boolean }) => {
  const { fps } = useVideoConfig();
  const lay = CARD_LAYOUT[p.design];
  const rtl = p.language === 'ar';
  const title = TEXTS[p.language].title;
  const nf = NAME_FONT[p.style];
  const size = nameSize(p.name, lay.width, p.style);
  const inSpring = (delay: number) => (animated ? spring({ frame: t - delay, fps, config: { damping: 200 } }) : 1);
  const titleIn = inSpring(6);
  const wishIn = animated ? interpolate(t, [58, 88], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }) : 1;
  const line = animated ? interpolate(t, [44, 80], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }) : 1;
  // Arabic letters change shape with their neighbours: the name is one span, never split per letter
  const letters = rtl || /[\u0600-\u06FF]/.test(p.name) ? [p.name] : [...p.name];
  return (
    <div style={{ position: 'absolute', inset: 0, width: CARD_SHEET.width, height: CARD_SHEET.height, background: BRAND.bg }}>
      <Img src={staticFile(`designs/${p.design}.jpg`)} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
      <div style={{ position: 'absolute', left: (CARD_SHEET.width - lay.width) / 2, width: lay.width, top: lay.top, display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', direction: rtl ? 'rtl' : 'ltr' }}>
        <div style={{ color: BRAND.gold, fontFamily: WISH_FONT[p.style], fontSize: 46, letterSpacing: rtl ? 0 : 2, opacity: titleIn, transform: `translateY(${(1 - titleIn) * 30}px)` }}>{title}</div>
        <div style={{ display: 'flex', justifyContent: 'center', whiteSpace: 'nowrap', marginTop: 22, fontFamily: nf.family, fontWeight: nf.weight, fontSize: size, lineHeight: 1.25, color: BRAND.snow, textShadow: `0 0 28px ${BRAND.tealGlow}` }}>
          {letters.map((ch, i) => {
            const s = inSpring(20 + i * 3);
            const pop = animated ? { display: 'inline-block', opacity: s, transform: `translateY(${(1 - s) * 50}px) scale(${0.6 + 0.4 * s})`, whiteSpace: 'pre' as const } : { whiteSpace: 'pre' as const };
            return <span key={i} style={pop}>{ch}</span>;
          })}
        </div>
        <div style={{ height: 5, width: 360 * line, background: BRAND.gold, borderRadius: 3, margin: '26px 0 30px' }} />
        <div style={{ color: BRAND.snow, fontFamily: WISH_FONT[p.style], fontSize: wishSize(p.wish, !!p.signature), lineHeight: 1.4, opacity: wishIn, fontWeight: 400, overflowWrap: 'anywhere' }}>{p.wish}</div>
        {p.signature ? <div style={{ marginTop: 22, color: lay.markFg, fontFamily: nf.family, fontWeight: nf.weight, fontSize: 36, lineHeight: 1.3, opacity: wishIn }}>{p.signature}</div> : null}
      </div>
      {p.mark ? (
        <div style={{ position: 'absolute', right: 30, bottom: 26, padding: '8px 20px 8px 16px', borderRadius: 999, background: lay.markBg, border: `2px solid ${lay.markFg}`, color: lay.markFg, fontFamily: "'Noto Sans', sans-serif", fontSize: 30, fontWeight: 700, letterSpacing: 1, direction: 'ltr', display: 'flex', alignItems: 'center', gap: 10 }}>
          <FirTree color={lay.markFg} />{CARD_MARK}
        </div>
      ) : null}
    </div>
  );
};

/** ARCHA.64 K6: the three lettering styles with the recipient's name, one under another, on the chosen design. */
export const CardFonts = (p: CardFontsProps) => {
  useFonts();
  const rtl = p.language === 'ar';
  const labels = STYLE_LABELS[p.language];
  const lay = CARD_LAYOUT[p.design];
  // the same sheet as the card: the three samples sit in the calm band between the top art and the tree
  return (
    <AbsoluteFill style={{ background: BRAND.bg }}>
      <Img src={staticFile(`designs/${p.design}.jpg`)} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
      <div style={{ position: 'absolute', left: (CARD_SHEET.width - lay.width) / 2, width: lay.width, top: lay.top + 10, display: 'flex', flexDirection: 'column', gap: 24, alignItems: 'center', textAlign: 'center', direction: rtl ? 'rtl' : 'ltr' }}>
        {(['classic', 'script', 'bold'] as const).map((st, i) => (
          <div key={st} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
            <div style={{ color: BRAND.gold, fontFamily: WISH_FONT[st], fontSize: 32, fontWeight: 700 }}>{i + 1}. {labels[st]}</div>
            <div style={{ whiteSpace: 'nowrap', fontFamily: NAME_FONT[st].family, fontWeight: NAME_FONT[st].weight, fontSize: Math.min(100, nameSize(p.name, lay.width, st)), lineHeight: 1.25, color: BRAND.snow, textShadow: `0 0 28px ${BRAND.tealGlow}` }}>{p.name}</div>
          </div>
        ))}
      </div>
    </AbsoluteFill>
  );
};

/** decision 82: the 12 designs as numbered thumbnails on one sheet; a premium one carries its Stars price. */
export const CardDesigns = (p: CardDesignsProps) => {
  useFonts();
  return (
    <AbsoluteFill style={{ background: BRAND.bg }}>
      <div style={{ position: 'absolute', left: 50, top: 50, right: 50, bottom: 50, display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gridTemplateRows: 'repeat(3, 1fr)', gap: 20 }}>
        {p.designs.map((d, i) => (
          <div key={d.id} style={{ position: 'relative', overflow: 'hidden', borderRadius: 18, boxShadow: `0 0 18px ${BRAND.tealGlow}` }}>
            <Img src={staticFile(`designs/${d.id}.jpg`)} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
            <div style={{ position: 'absolute', left: 12, top: 12, width: 64, height: 64, borderRadius: 32, background: BRAND.gold, color: '#1a1a1a', fontSize: 40, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{i + 1}</div>
            {d.premium ? <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: '10px 0', textAlign: 'center', background: 'rgba(0,0,0,0.62)', color: BRAND.gold, fontSize: 38, fontWeight: 700 }}>⭐ {p.stars}</div> : null}
          </div>
        ))}
      </div>
    </AbsoluteFill>
  );
};

/** The sample of an animation (ARCHA.64 K3): the same clip, small, short, silent, with the watermark. */
export const CardPreview = (p: CardProps) => <CardVideo {...p} preview />;

/** The still picture: frame 0, everything shown. */
export const Card = (p: CardProps) => {
  useFonts();
  return <AbsoluteFill><CardFace p={p} t={0} animated={false} /></AbsoluteFill>;
};

const FLAKES = Array.from({ length: 70 }, (_, i) => ({ x: random(`fx${i}`) * 1024, y: random(`fy${i}`) * 1600, r: 3 + random(`fr${i}`) * 7, v: 1.6 + random(`fv${i}`) * 3.2, sway: 10 + random(`fs${i}`) * 30, ph: random(`fp${i}`) * 6.28 }));
const STARS = Array.from({ length: 16 }, (_, i) => ({ x: 60 + random(`sx${i}`) * 904, y: 40 + random(`sy${i}`) * 430, s: 22 + random(`ss${i}`) * 40, ph: random(`sp${i}`) * 6.28, v: 0.08 + random(`sv${i}`) * 0.12 }));

/** The animated card: snow falls, stars twinkle and drift, the card slowly zooms, the text arrives one part after another, a music-box tune plays (6 s). */
export const CardVideo = (p: CardProps & { preview?: boolean }) => {
  useFonts();
  const frame = useCurrentFrame();
  const { width, durationInFrames, fps } = useVideoConfig();
  const k = width / CARD_SHEET.width;
  const zoom = interpolate(frame, [0, durationInFrames], [1, 1.03]);
  const out = interpolate(frame, [durationInFrames - 15, durationInFrames], [1, 0], { extrapolateLeft: 'clamp' });
  return (
    <AbsoluteFill style={{ background: BRAND.bg, overflow: 'hidden' }}>
      <div style={{ position: 'absolute', left: 0, top: 0, width: CARD_SHEET.width, height: CARD_SHEET.height, transform: `translate(${512 * k * (1 - zoom)}px, ${614 * k * (1 - zoom)}px) scale(${k * zoom})`, transformOrigin: '0 0' }}>
        <CardFace p={p} t={frame} animated />
        {STARS.map((s, i) => (
          <Sparkle key={`s${i}`} x={s.x + Math.sin(frame * s.v + s.ph) * 14} y={s.y + Math.cos(frame * s.v + s.ph) * 10} size={s.s * (0.7 + 0.3 * Math.sin(frame / 6 + s.ph))} opacity={0.25 + 0.7 * Math.max(0, Math.sin(frame / 9 + s.ph))} />
        ))}
        <svg width={CARD_SHEET.width} height={CARD_SHEET.height} style={{ position: 'absolute', inset: 0 }}>
          {FLAKES.map((f, i) => (
            <circle key={i} cx={f.x + Math.sin(frame / 18 + f.ph) * f.sway} cy={((f.y + frame * f.v * 2.2) % 1600) - 30} r={f.r} fill={BRAND.snow} opacity={0.55 + 0.3 * (f.r / 10)} />
          ))}
        </svg>
      </div>
      <AbsoluteFill style={{ background: BRAND.bg, opacity: 1 - out }} />
      {p.preview ? (
        <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
          {[-0.28, 0, 0.28].map((y) => (
            <div key={y} style={{ position: 'absolute', top: `${50 + y * 100}%`, transform: 'translateY(-50%) rotate(-24deg)', color: '#ffffff', opacity: 0.42, fontFamily: "'Noto Sans', 'Noto Sans Arabic', sans-serif", fontWeight: 700, fontSize: Math.round(width / 11), letterSpacing: 2, whiteSpace: 'nowrap', textShadow: '0 0 12px rgba(0,0,0,0.6)' }}>{PREVIEW_WORD[p.language]} · ARCHAJON</div>
          ))}
        </AbsoluteFill>
      ) : <Audio src={staticFile('music/card-jingle.wav')} volume={interpolate(frame, [0, 10, durationInFrames - fps, durationInFrames], [0, 0.9, 0.9, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })} />}
    </AbsoluteFill>
  );
};
