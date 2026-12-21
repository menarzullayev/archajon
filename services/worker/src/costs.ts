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
  card_image: 3_000,    // ARCHA.61: a still of the Remotion composition, CPU only
  card_video: 8_000,    // ARCHA.61: 6 s of frames with audio, CPU only
  card_portrait: 40_000, // ARCHA.64 K7: the same provider call as ai_image
  card_preview: 2_000,  // ARCHA.64 K3: 3.5 s small silent clip, CPU only
  card_fonts: 3_000,    // ARCHA.64: the lettering collage, a still like a card
  card_designs: 3_000,  // decision 82: the 12-design preview sheet, a still
  result_picture: 3_000,  // idea 2+3: the owner's tree picture, a still (CPU time of the Chromium render)
  card_wish: 1_500,     // ARCHA.61: one short completion, like a poem
} as const satisfies Record<EventPayload<'job.requested.v1'>['kind'], number>;

export function costFor(kind: Kind): number {
  return COST_MICRO_USD[kind];
}
