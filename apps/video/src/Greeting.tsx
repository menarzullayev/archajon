import { AbsoluteFill, interpolate, random, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { BRAND, TEXTS, type GreetingProps } from './brand.js';

const STARS = Array.from({ length: 40 }, (_, i) => ({
  x: random(`x${i}`) * 540,
  y: random(`y${i}`) * 960,
  r: 1.5 + random(`r${i}`) * 3,
  phase: random(`p${i}`) * Math.PI * 2,
}));

export const Greeting = ({ name, recipientKind, language }: GreetingProps) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const t = TEXTS[language];

  const fadeOut = interpolate(frame, [durationInFrames - 20, durationInFrames], [1, 0], { extrapolateLeft: 'clamp' });
  const titleIn = spring({ frame: frame - 8, fps, config: { damping: 200 } });
  const kindIn = spring({ frame: frame - 30, fps, config: { damping: 200 } });
  const line = interpolate(frame, [75, 120], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const words = name.split(' ').filter(Boolean).reduce<Array<{ text: string; start: number }>>((acc, text) => {
    const prev = acc.at(-1);
    return [...acc, { text, start: prev ? prev.start + [...prev.text].length : 0 }];
  }, []);
  const fontSize = Math.min(96, Math.floor(460 / (0.65 * Math.max(...words.map((w) => [...w.text].length), 1))));
  const glow = 0.55 + 0.15 * Math.sin(frame / 12);

  return (
    <AbsoluteFill style={{ background: BRAND.bg, opacity: fadeOut, fontFamily: "'Segoe UI', Helvetica, Arial, 'Noto Sans Arabic', Tahoma, sans-serif", direction: language === 'ar' ? 'rtl' : 'ltr' }}>
      <AbsoluteFill
        style={{ background: `radial-gradient(circle at 50% 42%, ${BRAND.teal} 0%, ${BRAND.bg} 68%)`, opacity: glow }}
      />
      <svg width={540} height={960} style={{ position: 'absolute' }}>
        {STARS.map((s, i) => (
          <circle key={i} cx={s.x} cy={s.y + frame * 0.4} r={s.r} fill={i % 5 === 0 ? BRAND.gold : BRAND.snow} opacity={0.35 + 0.35 * Math.sin(frame / 9 + s.phase)} />
        ))}
      </svg>
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: 40 }}>
        <div style={{ color: BRAND.gold, fontSize: 44, letterSpacing: language === 'ar' ? 0 : 2, opacity: titleIn, transform: `translateY(${(1 - titleIn) * 40}px)` }}>{t.title}</div>
        <div style={{ color: BRAND.snow, fontSize: 30, marginTop: 28, opacity: kindIn }}>{t.kinds[recipientKind]}</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', columnGap: 28, marginTop: 36 }}>
          {words.map((w) => (
            <div key={w.start} style={{ display: 'flex', whiteSpace: 'nowrap' }}>
              {/* Arabic letters change shape by their neighbours: one span per word, never per letter, or the joins break */}
              {(/[\u0600-\u06FF]/.test(w.text) ? [w.text] : [...w.text]).map((ch, i) => {
                const s = spring({ frame: frame - 45 - (w.start + i) * 3, fps, config: { damping: 12, stiffness: 140 } });
                return (
                  <span key={i} style={{ color: BRAND.snow, fontSize, fontWeight: 700, display: 'inline-block', opacity: s, transform: `translateY(${(1 - s) * 60}px) scale(${0.6 + 0.4 * s})`, textShadow: `0 0 24px ${BRAND.tealGlow}` }}>
                    {ch}
                  </span>
                );
              })}
            </div>
          ))}
        </div>
        <div style={{ height: 4, width: 320 * line, background: BRAND.gold, borderRadius: 2, marginTop: 28 }} />
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
