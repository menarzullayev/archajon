import { EnvelopeSimpleOpen, Star, TreeEvergreen, Trophy, UserCircle, type Icon } from '@phosphor-icons/react';
import { NavLink } from 'react-router';
import { useI18n } from '../i18n/index.tsx';

/** The five tab routes: the tab bar is shown on exactly these. */
export const TAB_ROUTES: readonly string[] = ['/home', '/board', '/letters', '/store', '/profile'];

const ITEMS: [string, 'uiNavTree' | 'uiNavBoard' | 'uiNavLetters' | 'uiNavStore' | 'uiNavProfile', Icon][] = [['/home', 'uiNavTree', TreeEvergreen], ['/board', 'uiNavBoard', Trophy], ['/letters', 'uiNavLetters', EnvelopeSimpleOpen], ['/store', 'uiNavStore', Star], ['/profile', 'uiNavProfile', UserCircle]];

/** Bottom tab bar (one instance, in Shell): 68 px, frosted glass over the scene, Phosphor Duotone icons (2026-12-19 decision), the active tab in a gold pill. */
export function Nav() {
  const { t } = useI18n();
  return (
    <nav data-name="shell.tab-bar" aria-label={t('uiNavLabel')} className="bleed-bar sticky bottom-0 z-10 flex h-tabbar shrink-0 items-stretch py-1">
      {ITEMS.map(([to, k, Glyph]) => (
        <NavLink key={to} to={to} replace data-name={`shell.tab-${to.slice(1)}`} className={({ isActive }) => `press flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl px-0 text-xs font-bold leading-tight ${isActive ? 'bg-accent/15 text-accent-text' : 'text-muted'}`}>
          <Glyph size={26} aria-hidden /><span data-nav-label className="max-w-full text-center">{t(k)}</span>
        </NavLink>
      ))}
    </nav>
  );
}
