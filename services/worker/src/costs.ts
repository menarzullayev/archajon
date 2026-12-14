import type { EventPayload } from '@archajon/shared';

type Kind = Extract<keyof typeof COST_MICRO_USD, string>;

/**
 * ESTIMATES, NOT MEASURED. Provider cost per finished job in micro-USD (1_000_000 = 1 USD).
 * Replace with measured values from provider invoices before using for unit economics.
 *  poem           ~ one short completion (a few hundred tokens)
 *  ai_image       ~ one medium-quality image generation
 *  ai_video       ~ one short (about 5-8 s) generated clip
 *  greeting_video ~ no provider fee; small allowance for CPU time of the Remotion render
 */
export const COST_MICRO_USD = {
  poem: 1_500,
  ai_image: 40_000,
  ai_video: 700_000,   // Veo 3.1 Fast, one 6-8 s clip: $0.60-0.80 (IQTISODIYOT-BIRLIK.md)
  greeting_video: 2_000,
} as const satisfies Record<EventPayload<'job.requested.v1'>['kind'], number>;

export function costFor(kind: Kind): number {
  return COST_MICRO_USD[kind];
}
