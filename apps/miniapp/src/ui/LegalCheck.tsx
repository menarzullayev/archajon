import { legalUrl, openLegal, type LegalKind } from '../flows/legal.ts';
import { useI18n } from '../i18n/index.tsx';
import { Icon } from './icons.tsx';
import { CheckRow } from './Option.tsx';

/** A tick box with the name of a legal text and a link that opens its published page in the person's language (through openLegal, not a plain navigation). */
export function LegalCheck({ id, label, kind, checked, onChange, name }: { id: string; label: string; kind: LegalKind; checked: boolean; onChange: (v: boolean) => void; name?: string | undefined }) {
  const { lang } = useI18n();
  return (
    <CheckRow card id={id} name={name} checked={checked} onChange={onChange} trailing={
      <a data-name={name && `${name}-link`} href={legalUrl(kind, lang)} target="_blank" rel="noreferrer" onClick={(e) => { e.preventDefault(); openLegal(kind, lang); }} className="press -my-1 -me-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-accent-text" aria-label={`${label} (link)`}><Icon name="arrowRight" size={20} className="-rotate-45" /></a>
    }>
      <span className="text-base">{label}</span>
    </CheckRow>
  );
}

