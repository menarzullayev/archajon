import { NavLink } from 'react-router';
import { useI18n } from '../i18n/index.tsx';

const ITEMS = [['/home', 'uiNavTree'], ['/board', 'uiNavBoard'], ['/store', 'uiNavStore']] as const;

export function Nav() {
  const { t } = useI18n();
  return (
    <nav aria-label={t('uiNavLabel')} className="sticky bottom-0 mt-4 flex gap-2 bg-bg py-2">
      {ITEMS.map(([to, k]) => (
        <NavLink key={to} to={to} replace className={({ isActive }) => `flex min-h-12 flex-1 items-center justify-center rounded-(--radius-base) font-heading font-semibold ${isActive ? 'bg-primary text-primary-ink' : 'bg-surface-2 text-ink'}`}>{t(k)}</NavLink>
      ))}
    </nav>
  );
}
