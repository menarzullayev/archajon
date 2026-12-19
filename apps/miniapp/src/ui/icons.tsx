import type { SVGProps } from 'react';

/** One icon set, one style: 24x24 grid, 2px round-cap outline, currentColor. Decorative by default (aria-hidden); the button around it carries the label. */
const P = {
  back: 'M19 12H5m6-6-6 6 6 6',
  arrowRight: 'M5 12h14m-6-6 6 6-6 6',
  close: 'M6 6l12 12M18 6 6 18',
  check: 'm5 12.5 4.5 4.5L19 7.5',
  chevronDown: 'm6 9 6 6 6-6',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm-9 9h18M12 3c2.6 2.4 3.9 5.4 3.9 9s-1.3 6.6-3.9 9c-2.6-2.4-3.9-5.4-3.9-9S9.4 5.4 12 3Z',
  volume: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4Zm12.5-1.5a5.5 5.5 0 0 1 0 8m2.5-10.5a9 9 0 0 1 0 13',
  volumeOff: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4Zm12 .5 5 5m0-5-5 5',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0-5v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z',
  share: 'M18 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM6 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm12 7a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM8.6 13.5l6.8 4M15.4 6.5l-6.8 4',
  copy: 'M9 9h10v11H9V9Zm-4 6V4h10',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1',
  story: 'M7 4h10v16H7V4ZM3 7v10m18-10v10',
  lock: 'M6 11h12v9H6v-9Zm2 0V8a4 4 0 0 1 8 0v3',
  shield: 'M12 3 5 6v5.5c0 4.3 2.9 7.6 7 9.5 4.1-1.9 7-5.2 7-9.5V6l-7-3Z',
  tree: 'M12 3 7 10h3l-4 6h4l-2 3h10l-2-3h4l-4-6h3l-5-7Zm0 16v3',
  podium: 'M4 20V12h5v8M9 20V5h6v15M15 20v-6h5v6M3 20h18',
  mail: 'M3 6h18v12H3V6Zm0 1 9 7 9-7',
  store: 'M4 9 5.5 4h13L20 9M4 9v11h16V9M4 9c0 1.7 1.3 3 2.7 3S9.3 10.700 9.300 9c0 1.700 1.300 3 2.700 3s2.700-1.300 2.700-3c0 1.700 1.300 3 2.700 3S20 10.700 20 9M10 20v-4h4v4',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0',
  star: 'm12 3 2.700 5.600 6.100.8-4.500 4.200 1.100 6.100L12 16.700 6.600 19.700l1.100-6.100L3.200 9.400l6.100-.8L12 3Z',
  bolt: 'M13 3 5 13.500h6L10 21l8-10.500h-6L13 3Z',
  sparkles: 'M10 4l1.600 4.400L16 10l-4.400 1.600L10 16l-1.600-4.400L4 10l4.400-1.600L10 4Zm8 9 .8 2.200L21 16l-2.200.8L18 19l-.8-2.200L15 16l2.200-.8L18 13Z',
  wifiOff: 'M3 3l18 18M2 9a15 15 0 0 1 5-3m4-1a15 15 0 0 1 11 4M5 13a10 10 0 0 1 3-2m4-1a10 10 0 0 1 7 3M8.500 16.500a5 5 0 0 1 3.500-1.500m3.500 1.500A5 5 0 0 1 17 17M12 20h.01',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 5v4.500l3 2',
  checkCircle: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm-4 9.200 2.800 2.800L16 9.500',
  xCircle: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm-3 6 6 6m0-6-6 6',
  alert: 'M12 3 2.500 20h19L12 3Zm0 6.500v4.500m0 3h.01',
  trophy: 'M8 4h8v6a4 4 0 0 1-8 0V4Zm0 2H4v1.500A3.500 3.500 0 0 0 7.500 11M16 6h4v1.500a3.500 3.500 0 0 1-3.500 3.500M12 14v4m-4 3h8',
  wrench: 'M14.500 6.500a4 4 0 0 0 4.800 4.800L21 13l-8 8-2.800-2.800L3 11.500 6 8.500l2.200.9A4 4 0 0 1 14.500 6.500Z',
  refresh: 'M20 12a8 8 0 1 1-2.400-5.700M20 4v4.500h-4.500',
  palette: 'M12 3a9 9 0 1 0 0 18h1.6a1.4 1.4 0 0 0 0-2.8H12a2 2 0 0 1 0-4h4.2A4.8 4.8 0 0 0 16.2 3H12Zm-4.5 6a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4Zm3.5-3a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4Zm4.5 0a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4Z',
} as const;
export type IconName = keyof typeof P;

/** Icons that point in a reading direction: flipped in right-to-left text. */
const MIRROR: ReadonlySet<IconName> = new Set<IconName>(['back', 'arrowRight']);

export function Icon({ name, size = 24, className, ...p }: { name: IconName; size?: number } & Omit<SVGProps<SVGSVGElement>, 'name'>) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false" className={MIRROR.has(name) ? `rtl:-scale-x-100 ${className ?? ''}`.trim() : className} {...p}>
      <path d={P[name]} />
    </svg>
  );
}
