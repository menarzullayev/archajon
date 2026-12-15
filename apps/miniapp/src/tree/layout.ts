export interface Ornament { displayName: string; score: number; slot: number }
export interface Placed { x: number; y: number; z: number; color: string; name: string }

export const BAUBLE_COLORS = ['#FDBB41', '#E4572E', '#DBF2F3', '#157670'] as const;
const HEIGHT = 3.2;

/** Hangs ornaments on a spiral round the cone; the slot decides the place so a bauble never moves when others arrive. */
export function placeBaubles(ornaments: readonly Ornament[]): Placed[] {
  return ornaments.map((o) => {
    const t = ((o.slot * 0.61803398875) % 1 + 1) % 1; // golden-ratio spread over the height
    const y = 0.35 + t * (HEIGHT - 0.7);
    const radius = (1 - y / (HEIGHT + 0.2)) * 1.25 + 0.06;
    const a = o.slot * 2.399963; // golden angle
    return { x: Math.cos(a) * radius, y, z: Math.sin(a) * radius, color: BAUBLE_COLORS[Math.abs(o.slot) % BAUBLE_COLORS.length]!, name: o.displayName };
  });
}
