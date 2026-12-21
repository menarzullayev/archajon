import { NavLink, Outlet } from 'react-router';
import { useAuth } from '../auth/AuthProvider.tsx';
import { LANG_NAMES } from '@archajon/shared/i18n/lazy';
import { ADMIN_LANGS } from '../i18n/dict.ts';
import { toAdminLang, useI18n } from '../i18n/index.tsx';
import type { AKey } from '../i18n/dict.ts';
import { Badge, Button, Select } from './kit.tsx';

/** A section shows when the API's catalogue lists at least one of its actions for the caller's role. */
export const SECTIONS: { path: string; label: AKey; any: string[] }[] = [
  { path: '/', label: 'navDashboard', any: ['system.status', 'extras.owner_stats'] },
  { path: '/users', label: 'navUsers', any: ['users.search'] },
  { path: '/finance', label: 'navFinance', any: ['finance.refunds_list', 'finance.flags_list', 'finance.report_revenue', 'extras.promo_list', 'finance.points_adjust'] },
  { path: '/content', label: 'navContent', any: ['content.reports_list', 'content.legal_list'] },
  { path: '/moderation', label: 'navModeration', any: ['moderation.appeals_list', 'moderation.history', 'moderation.reports_list'] },
  { path: '/support', label: 'navSupport', any: ['support.tickets_list'] },
  { path: '/system', label: 'navSystem', any: ['system.status'] },
  { path: '/logs', label: 'navLogs', any: ['admin.audit', 'admin.view_log'] },
  { path: '/incidents', label: 'navIncidents', any: ['incidents.list'] },
  { path: '/roles', label: 'navRoles', any: ['admin.roles_list'] },
];

export function Shell() {
  const { t, lang, setLang } = useI18n();
  const { auth, can, signOut } = useAuth();
  const items = SECTIONS.filter((s) => s.any.some(can));
  const link = ({ isActive }: { isActive: boolean }) => `flex min-h-12 items-center rounded-(--radius-base) px-3 text-sm font-semibold whitespace-nowrap md:text-base ${isActive ? 'bg-primary text-primary-ink' : 'text-ink'}`;
  return (
    <div className="flex min-h-full flex-col md:flex-row">
      <nav aria-label={t('navLabel')} className="order-last fixed inset-x-0 bottom-0 z-40 flex gap-1 overflow-x-auto border-t border-line bg-surface p-1 pb-safe md:static md:order-none md:w-56 md:shrink-0 md:flex-col md:overflow-visible md:border-t-0 md:border-e md:p-3">
        <div className="hidden px-3 py-3 font-heading text-lg font-bold md:block">{t('appName')}</div>
        {items.map((s) => <NavLink key={s.path} to={s.path} end={s.path === '/'} className={link}>{t(s.label)}</NavLink>)}
      </nav>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="pt-safe flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-4 py-2">
          <span className="font-heading font-bold md:hidden">{t('appName')}</span>
          <div className="ms-auto flex items-center gap-2">
            {auth.status === 'ready' && <Badge tone="ok">{t(`role_${auth.catalog.role}`)}</Badge>}
            <Select aria-label={t('lang')} value={lang} onChange={(e) => setLang(toAdminLang(e.target.value))} className="!w-auto">{ADMIN_LANGS.map((l) => <option key={l} value={l}>{LANG_NAMES[l]}</option>)}</Select>
            {auth.status === 'ready' && auth.via === 'web' && <Button variant="ghost" onClick={signOut}>{t('signOut')}</Button>}
          </div>
        </header>
        <main className="flex-1 p-4 pb-28 md:p-6 md:pb-6"><div className="mx-auto flex max-w-6xl flex-col gap-4"><Outlet /></div></main>
      </div>
    </div>
  );
}
