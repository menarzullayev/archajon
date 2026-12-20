import type { Lang } from '../i18n/translate.ts';

/** ARCHA.59: the language's flag as a small picture (public/flags/<lang>.webp); decorative, the language name sits next to it. */
export function LangFlag({ lang }: { lang: Lang }) {
  return <img data-name={`lang-flag.${lang}-image`} src={`${import.meta.env.BASE_URL}flags/${lang}.webp`} alt="" aria-hidden width={40} height={40} className="h-10 w-10 shrink-0 object-contain" draggable={false} />;
}
