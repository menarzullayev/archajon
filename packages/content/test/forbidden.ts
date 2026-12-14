/**
 * Small forbidden-word lists per language (substring match, lowercase): politics, religion, alcohol, sexual content.
 * This is a tripwire for obvious slips, NOT a moderation system; the human review checklist in README.md still applies.
 */
export const FORBIDDEN: Record<'uz' | 'ru' | 'en', string[]> = {
  uz: ['siyosat', 'prezident', 'saylov', 'partiya', ' din ', 'namoz', 'ramazon', 'islom', 'xristian', 'masjid', 'cherkov', 'aroq', 'vodka', 'pivo', 'sharob', 'alkogol', 'konyak', 'shampan', 'jinsiy', 'seks', 'yalang', 'porno'],
  ru: ['политик', 'президент', 'выбор', 'партия', 'религи', 'молитв', 'рамадан', 'ислам', 'христиан', 'мечеть', 'церковь', 'водк', 'пиво', 'вино', 'алкогол', 'коньяк', 'шампанск', 'секс', 'порно', 'голый', 'обнаж'],
  en: ['politic', 'president', 'election', 'party leader', 'religion', 'prayer', 'ramadan', 'islam', 'christian', 'mosque', 'church', 'vodka', 'beer', 'wine', 'alcohol', 'cognac', 'champagne', 'whisky', 'sex', 'porn', 'naked', 'nude'],
};

/** Returns the first forbidden term found in `text` (case-insensitive), or null. */
export function containsForbidden(lang: keyof typeof FORBIDDEN, text: string): string | null {
  const t = ` ${text.toLowerCase()} `;
  return FORBIDDEN[lang].find((w) => t.includes(w)) ?? null;
}
