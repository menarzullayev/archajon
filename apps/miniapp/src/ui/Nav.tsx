import { NavLink } from 'react-router';
import { useI18n } from '../i18n/index.tsx';
import { Icon, type IconName } from './icons.tsx';

const ITEMS: [string, 'uiNavTree' | 'uiNavBoard' | 'uiNavLetters' | 'uiNavStore' | 'uiNavProfile', IconName][] = [['/home', 'uiNavTree', 'tree'], ['/board', 'uiNavBoard', 'podium'], ['/letters', 'uiNavLetters', 'mail'], ['/store', 'uiNavStore', 'store'], ['/profile', 'uiNavProfile', 'user']];

/** Bottom tab bar: 64 px, icon over label, the active tab sits in a raised pill with gold text. */
export function Nav() {
  const { t } = useI18n();
  return (
    <nav aria-label={t('uiNavLabel')} className="sticky bottom-0 z-10 mt-4 flex h-tabbar items-stretch border-t border-line bg-bg py-1">
      {ITEMS.map(([to, k, icon]) => (
        <NavLink key={to} to={to} replace className={({ isActive }) => `press flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-0 text-[11px] font-semibold leading-tight ${isActive ? 'bg-surface-2 text-accent-text' : 'text-muted'}`}>
          <Icon name={icon} size={22} /><span data-nav-label className="max-w-full text-center">{t(k)}</span>
        </NavLink>
      ))}
    </nav>
  );
}
