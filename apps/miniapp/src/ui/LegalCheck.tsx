import { legalUrl, openLegal, type LegalKind } from '../flows/legal.ts';
import { useI18n } from '../i18n/index.tsx';
import { Icon } from './icons.tsx';
import { CheckRow } from './Option.tsx';

/** A tick box with the name of a legal text and a link that opens its published page in the person's language (through openLegal, not a plain navigation). */
export function LegalCheck({ id, label, kind, checked, onChange }: { id: string; label: string; kind: LegalKind; checked: boolean; onChange: (v: boolean) => void }) {
  const { lang } = useI18n();
  return (
    <CheckRow card id={id} checked={checked} onChange={onChange}>
      {label} <a href={legalUrl(kind, lang)} target="_blank" rel="noreferrer" onClick={(e) => { e.preventDefault(); openLegal(kind, lang); }} className="inline-flex min-h-6 min-w-6 items-center align-middle text-accent-text" aria-label={`${label} (link)`}><Icon name="arrowRight" size={18} className="-rotate-45" /></a>
    </CheckRow>
  );
}

