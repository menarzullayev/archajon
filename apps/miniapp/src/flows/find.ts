/** Idea 13: the typed number, digits only, at most six; the search button needs exactly six. */
export const normalizeFindNumber = (s: string): string => s.replace(/\D/g, '').slice(0, 6);
export const isFindNumber = (s: string): boolean => /^\d{6}$/.test(s);
