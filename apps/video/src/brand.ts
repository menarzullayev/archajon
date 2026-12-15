// Palette from archajon-3d (glow-scene.js / shapes.js).
export const BRAND = { bg: '#012727', teal: '#157670', tealGlow: '#2fc4b4', snow: '#dbf2f3', gold: '#fdbb41' } as const;

export const GREETING = { id: 'Greeting', width: 540, height: 960, fps: 30, durationInFrames: 180 } as const;

export type GreetingProps = {
  name: string;
  recipientKind: 'friend' | 'family' | 'colleague' | 'teacher';
  language: 'uz' | 'ru' | 'en' | 'kk' | 'tg' | 'tr' | 'ar';
};

export const DEFAULT_PROPS: GreetingProps = { name: 'Aziza', recipientKind: 'friend', language: 'uz' };

export const TEXTS: Record<GreetingProps['language'], { title: string; kinds: Record<GreetingProps['recipientKind'], string> }> = {
  uz: {
    title: 'Yangi yil muborak',
    kinds: { friend: "Aziz do'stim", family: 'Yaqinlarim', colleague: 'Hamkasbim', teacher: 'Hurmatli ustoz' },
  },
  ru: {
    title: 'С Новым годом',
    kinds: { friend: 'Дорогой друг', family: 'Родные', colleague: 'Коллега', teacher: 'Уважаемый учитель' },
  },
  en: {
    title: 'Happy New Year',
    kinds: { friend: 'Dear friend', family: 'Dear family', colleague: 'Dear colleague', teacher: 'Dear teacher' },
  },
  kk: {
    title: 'Жаңа жыл құтты болсын',
    kinds: { friend: 'Қымбатты досым', family: 'Жақындарым', colleague: 'Әріптесім', teacher: 'Құрметті ұстаз' },
  },
  tg: {
    title: 'Соли нав муборак',
    kinds: { friend: 'Дӯсти азизам', family: 'Наздиконам', colleague: 'Ҳамкорам', teacher: 'Устоди муҳтарам' },
  },
  tr: {
    title: 'Yeni yılınız kutlu olsun',
    kinds: { friend: 'Sevgili arkadaşım', family: 'Sevgili ailem', colleague: 'Sevgili meslektaşım', teacher: 'Sayın öğretmenim' },
  },
  ar: {
    title: 'كل عام وأنتم بخير',
    kinds: { friend: 'صديقي العزيز', family: 'عائلتي الغالية', colleague: 'زميلي العزيز', teacher: 'معلمي الفاضل' },
  },
};
