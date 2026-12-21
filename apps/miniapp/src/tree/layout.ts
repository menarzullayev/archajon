import type { Spot } from './tiers.ts';

export interface Ornament { displayName: string; score: number; slot: number; photo?: string | null; hidden?: boolean; glyph?: string | undefined; spot?: Spot | undefined; quiet?: boolean | undefined }
