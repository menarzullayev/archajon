// The picture a greeting is shown with when it opens (ARCHA.64 look step, idea 46 family). Three looks from the existing tree look
// presets; the default for every greeting made before the step existed is `night`. The step itself is behind the `greeting_look` switch.
export const GREETING_LOOKS = ['night', 'real', 'aurora'] as const;
export type GreetingLook = (typeof GREETING_LOOKS)[number];
export const DEFAULT_GREETING_LOOK: GreetingLook = 'night';

export const isGreetingLook = (v: unknown): v is GreetingLook => (GREETING_LOOKS as readonly unknown[]).includes(v);
