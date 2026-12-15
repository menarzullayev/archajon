import { useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Empty, Tabs } from './kit.tsx';
import { useI18n } from '../i18n/index.tsx';

export interface TabDef { id: string; label: string; need: string }
/** Tabs a role may use: hidden when the catalogue lacks the tab's read action (the API still decides). */
export function useTabs(defs: TabDef[], label: string) {
  const { can } = useAuth();
  const { t } = useI18n();
  const tabs = defs.filter((d) => can(d.need));
  const [pick, setPick] = useState(tabs[0]?.id ?? '');
  const value = tabs.some((x) => x.id === pick) ? pick : (tabs[0]?.id ?? '');
  return { value, bar: tabs.length === 0 ? <Empty text={t('noPermission')} /> : <Tabs tabs={tabs} value={value} onChange={setPick} label={label} /> };
}
