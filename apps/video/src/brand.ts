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

// ---- ARCHA.61: the chat card (a still picture and a 6 s animated clip). The lists mirror packages/shared/src/card.ts (the worker test keeps them equal). ----
export type CardKind = 'friend' | 'mother' | 'father' | 'teacher' | 'colleague' | 'beloved' | 'family';
export type CardDesign = 'classic' | 'night' | 'snowfall' | 'lights' | 'gifts' | 'registan' | 'gold' | 'atlas';
export type CardStyle = 'classic' | 'script' | 'bold';
export type CardProps = { name: string; recipientKind: CardKind; language: GreetingProps['language']; design: CardDesign; style: CardStyle; wish: string; mark: boolean };

/** Everything is laid out on a 1024x1536 sheet; the clip scales it down. */
export const CARD_SHEET = { width: 1024, height: 1536 } as const;
export const CARD_STILL = { id: 'Card', ...CARD_SHEET, fps: 30, durationInFrames: 1 } as const;
export const CARD_CLIP = { id: 'CardVideo', width: 720, height: 1080, fps: 30, durationInFrames: 180 } as const;
export const CARD_MARK = '@archajon_game';

export const CARD_DEFAULTS: CardProps = { name: 'Aziza', recipientKind: 'mother', language: 'uz', design: 'classic', style: 'script', wish: "Onajon, mehringiz mening eng katta boyligim. Yangi yilda sog'-salomat bo'ling!", mark: true };

/** Where the text starts on each design (px from the top of the 1536 sheet) and how wide its column is. Framed designs leave less room. The text flows down from `top`; the trees start near y=950. */
export const CARD_LAYOUT: Record<CardDesign, { width: number; top: number }> = {
  classic: { width: 860, top: 270 }, night: { width: 860, top: 270 }, snowfall: { width: 860, top: 270 },
  lights: { width: 860, top: 290 }, gifts: { width: 860, top: 320 }, registan: { width: 860, top: 300 },
  gold: { width: 660, top: 370 }, atlas: { width: 700, top: 340 },
};
