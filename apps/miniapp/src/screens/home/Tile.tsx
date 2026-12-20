import { Icon, type IconName } from '../../ui/icons.tsx';

/** Square-ish action tile: icon over a short label (Stitch 12 actions, Stitch 18 share options). */
export function Tile({ name, icon, label, onClick }: { name: string; icon: IconName; label: string; onClick: () => void }) {
  return (
    <button type="button" data-name={name} onClick={onClick} className="press flex min-h-20 min-w-0 flex-1 flex-col items-center justify-center gap-1.5 rounded-(--radius-base) border border-line bg-surface px-2 py-3 text-sm font-semibold text-ink">
      <Icon name={icon} className="shrink-0 text-accent-text" />
      <span className="max-w-full truncate">{label}</span>
    </button>
  );
}
