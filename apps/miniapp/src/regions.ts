import type { Key } from './i18n/translate.ts';

/** The region codes of core.users.region and their localized names (`uiRegion_<code>`), shared by Region.tsx, Account.tsx and the first screen. */
export const REGIONS = ['toshkent_sh', 'toshkent_v', 'samarqand', 'buxoro', 'xorazm', 'navoiy', 'qashqadaryo', 'surxondaryo', 'jizzax', 'sirdaryo', 'fargona', 'andijon', 'namangan', 'qoraqalpogiston'] as const;
export type Region = (typeof REGIONS)[number];
export const regionKey = (r: string): Key | null => ((REGIONS as readonly string[]).includes(r) ? (`uiRegion_${r}` as Key) : null);
