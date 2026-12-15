/**
 * Small forbidden-word lists per language (substring match, lowercase): politics, religion, alcohol, sexual content.
 * This is a tripwire for obvious slips, NOT a moderation system; the human review checklist in README.md still applies.
 */
export const FORBIDDEN: Record<'uz' | 'ru' | 'en' | 'kk' | 'tg' | 'tr' | 'ar', string[]> = {
  uz: ['siyosat', 'prezident', 'saylov', 'partiya', ' din ', 'namoz', 'ramazon', 'islom', 'xristian', 'masjid', 'cherkov', 'aroq', 'vodka', 'pivo', 'sharob', 'alkogol', 'konyak', 'shampan', 'jinsiy', 'seks', 'yalang', 'porno'],
  ru: ['политик', 'президент', 'выбор', 'партия', 'религи', 'молитв', 'рамадан', 'ислам', 'христиан', 'мечеть', 'церковь', 'водк', 'пиво', 'вино', 'алкогол', 'коньяк', 'шампанск', 'секс', 'порно', 'голый', 'обнаж'],
  en: ['politic', 'president', 'election', 'party leader', 'religion', 'prayer', 'ramadan', 'islam', 'christian', 'mosque', 'church', 'vodka', 'beer', 'wine', 'alcohol', 'cognac', 'champagne', 'whisky', 'sex', 'porn', 'naked', 'nude'],
  kk: ['саясат', 'президент', 'сайлау', 'партия', ' дін ', 'намаз', 'рамазан', 'ислам', 'христиан', 'мешіт', 'шіркеу', 'арақ', 'сыра ', 'шарап', 'алкоголь', 'коньяк', 'шампан', 'секс', 'порно', 'жалаңаш'],
  tg: ['сиёсат', 'президент', 'интихобот', 'ҳизб', ' дин ', 'намоз', 'рамазон', 'ислом', 'масҷид', 'калисо', 'арақ', 'пиво', 'шароб', 'алкогол', 'коньяк', 'шампан', 'секс', 'порно', 'урён'],
  tr: ['siyaset', 'cumhurbaşkan', 'seçim', 'siyasi parti', ' din ', ' dini ', 'namaz', 'ramazan', 'oruç', 'islam', 'hristiyan', 'cami', 'kilise', 'dua ', 'ibadet', 'bayram', ' rakı', 'şarap', ' bira ', 'votka', 'alkol', 'viski', 'şampanya', 'cinsel', 'seks', 'porno', 'çıplak', 'kumar', 'bahis', 'uyuşturucu'],
  ar: ['سياسة', 'سياسي', 'رئيس الجمهورية', 'انتخاب', 'حزب', ' دين ', ' ديني ', 'صلاة', 'رمضان', 'صيام', 'إسلام', 'مسيحي', 'مسجد', 'كنيسة', 'دعاء', 'عبادة', 'خمر', 'نبيذ', ' بيرة', 'ويسكي', 'فودكا', 'كحول', 'شمبانيا', ' جنس ', 'إباحي', 'عاري', 'قمار', 'مخدرات'],
};

/** Returns the first forbidden term found in `text` (case-insensitive), or null. */
export function containsForbidden(lang: keyof typeof FORBIDDEN, text: string): string | null {
  const t = ` ${text.toLowerCase()} `;
  return FORBIDDEN[lang].find((w) => t.includes(w)) ?? null;
}
