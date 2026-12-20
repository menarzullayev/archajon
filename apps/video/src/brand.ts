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
export type CardDesign = 'classic' | 'night' | 'snowfall' | 'lights' | 'gifts' | 'registan' | 'gold' | 'atlas' | 'diamond' | 'neon' | 'aurora' | 'suzani';
export type CardStyle = 'classic' | 'script' | 'bold';
export type CardProps = { name: string; recipientKind: CardKind; language: GreetingProps['language']; design: CardDesign; style: CardStyle; wish: string; mark: boolean;
  /** the whole sign-off line ("Hurmat bilan, Ali"), drawn under the wish; none when absent or null (ARCHA.64 K1) */
  signature?: string | null };
/** The collage of the three lettering styles on one design, with the recipient's name (ARCHA.64 K6). */
export type CardFontsProps = { name: string; design: CardDesign; language: GreetingProps['language'] };

/** Everything is laid out on a 1024x1536 sheet; the clip scales it down. */
export const CARD_SHEET = { width: 1024, height: 1536 } as const;
export const CARD_STILL = { id: 'Card', ...CARD_SHEET, fps: 30, durationInFrames: 1 } as const;
export const CARD_CLIP = { id: 'CardVideo', width: 720, height: 1080, fps: 30, durationInFrames: 180 } as const;
export const CARD_MARK = '@archajon_game';
/** The word across a sample (per language: the person must understand it is a sample). */
export const PREVIEW_WORD: Record<GreetingProps['language'], string> = { uz: 'NAMUNA', ru: 'ОБРАЗЕЦ', en: 'SAMPLE', kk: 'ҮЛГІ', tg: 'НАМУНА', tr: 'ÖRNEK', ar: 'عيّنة' };
/** ARCHA.64 K3: the free sample of an animation: small, short, no sound, a watermark across it. */
export const CARD_PREVIEW = { id: 'CardPreview', width: 360, height: 540, fps: 30, durationInFrames: 105 } as const;
export const CARD_FONTS = { id: 'CardFonts', width: 1024, height: 1536, fps: 30, durationInFrames: 1 } as const;
export const CARD_FONTS_DEFAULTS: CardFontsProps = { name: 'Aziza', design: 'classic', language: 'uz' };
/** decision 82: the preview sheet of the 12 designs: numbered thumbnails, premium ones with their Stars price (the same for every language: no words in it). */
export type CardDesignsProps = { designs: Array<{ id: string; premium: boolean }>; stars: number };
export const CARD_DESIGNS_SHEET = { id: 'CardDesigns', width: 1200, height: 1400, fps: 30, durationInFrames: 1 } as const;
export const CARD_DESIGNS_DEFAULTS: CardDesignsProps = { designs: [{ id: 'classic', premium: false }, { id: 'gold', premium: true }], stars: 12 };
/** The names under the three samples of the collage (the same words as the style buttons of the bot). */
export const STYLE_LABELS: Record<GreetingProps['language'], Record<CardStyle, string>> = {
  uz: { classic: 'Klassik', script: "Qo'lyozma", bold: 'Oddiy' }, ru: { classic: 'Классика', script: 'Рукопись', bold: 'Простой' }, en: { classic: 'Classic', script: 'Handwriting', bold: 'Plain' },
  kk: { classic: 'Классика', script: 'Қолжазба', bold: 'Қарапайым' }, tg: { classic: 'Классикӣ', script: 'Дастхат', bold: 'Оддӣ' }, tr: { classic: 'Klasik', script: 'El yazısı', bold: 'Sade' }, ar: { classic: 'كلاسيكي', script: 'خط اليد', bold: 'بسيط' },
};

export const CARD_DEFAULTS: CardProps = { name: 'Aziza', recipientKind: 'mother', language: 'uz', design: 'classic', style: 'script', wish: "Onajon, mehringiz mening eng katta boyligim. Yangi yilda sog'-salomat bo'ling!", mark: true };

/** Where the text starts on each design (px from the top of the 1536 sheet), how wide its column is, and the colours of the corner mark (text, chip) that suit the design. Framed designs leave less room. The text flows down from `top`; the trees start near y=950. */
const TEAL_CHIP = 'rgba(1,39,39,0.82)';
export const CARD_LAYOUT: Record<CardDesign, { width: number; top: number; markFg: string; markBg: string }> = {
  classic: { width: 860, top: 270, markFg: BRAND.gold, markBg: TEAL_CHIP }, night: { width: 860, top: 270, markFg: BRAND.gold, markBg: TEAL_CHIP }, snowfall: { width: 860, top: 270, markFg: BRAND.gold, markBg: TEAL_CHIP },
  lights: { width: 860, top: 290, markFg: BRAND.gold, markBg: TEAL_CHIP }, gifts: { width: 860, top: 320, markFg: BRAND.gold, markBg: TEAL_CHIP }, registan: { width: 860, top: 300, markFg: BRAND.gold, markBg: TEAL_CHIP },
  gold: { width: 660, top: 370, markFg: BRAND.gold, markBg: TEAL_CHIP }, atlas: { width: 700, top: 340, markFg: BRAND.gold, markBg: TEAL_CHIP },
  diamond: { width: 620, top: 400, markFg: '#bfeff5', markBg: 'rgba(1,39,39,0.88)' }, neon: { width: 700, top: 380, markFg: '#ff5ad2', markBg: 'rgba(8,2,30,0.88)' },
  aurora: { width: 760, top: 470, markFg: '#c7b3ff', markBg: 'rgba(1,39,39,0.86)' }, suzani: { width: 620, top: 400, markFg: '#ff8c7a', markBg: 'rgba(1,39,39,0.88)' },
};
