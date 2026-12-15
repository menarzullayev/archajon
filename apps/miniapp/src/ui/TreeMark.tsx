/** Flat vector tree used by the splash and as the 2D fallback when WebGL is unavailable. */
export function TreeMark({ baubles = [] as string[], className = '' }: { baubles?: string[]; className?: string }) {
  const spots: [number, number][] = [[100, 70], [78, 112], [126, 118], [60, 160], [100, 168], [142, 158]];
  const colors = ['var(--c-accent)', 'var(--c-danger)', 'var(--c-text)'];
  return (
    <svg viewBox="0 0 200 230" role="img" aria-hidden className={className}>
      <polygon points="100,20 150,100 50,100" fill="var(--c-primary)" />
      <polygon points="100,60 165,150 35,150" fill="var(--c-primary)" opacity=".85" />
      <polygon points="100,100 180,200 20,200" fill="var(--c-primary)" opacity=".7" />
      <rect x="90" y="200" width="20" height="24" rx="3" fill="var(--c-border)" />
      <polygon points="100,2 106,16 121,16 109,25 114,40 100,31 86,40 91,25 79,16 94,16" fill="var(--c-accent)" />
      {(baubles.length ? baubles : ['1', '2', '3', '4', '5', '6']).slice(0, spots.length).map((_, i) => (
        <circle key={i} cx={spots[i]![0]} cy={spots[i]![1]} r="7" fill={colors[i % 3]} className={baubles.length ? '' : 'shimmer'} style={{ animationDelay: `${i * 0.25}s` }} />
      ))}
    </svg>
  );
}
