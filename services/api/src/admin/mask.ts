/** Personal data is masked by default: one visible character, then stars. Real values only through an action that writes the view log. */
export const mask = (s: string | null | undefined): string | null => (s ? `${[...s][0]}***` : null);
