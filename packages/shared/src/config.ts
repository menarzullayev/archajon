import { z } from 'zod';

/** The ONLY place that knows the public domain: PUBLIC_BASE_URL (ARCHA.10). Moving to archajon.uz = change one env value. */
export const BaseConfig = z.object({
  PUBLIC_BASE_URL: z.string().url().refine((u) => u.startsWith('https://') && !u.endsWith('/'), 'https URL without trailing slash'),
});
export type BaseConfig = z.infer<typeof BaseConfig>;

export function publicUrl(base: string, path: string): string {
  if (!path.startsWith('/')) throw new Error('path must start with /');
  return `${base}${path}`;
}

/** Deep links always derive from config, never from literals. */
export const links = {
  // the API serves the built Mini App under /app/ (services/api MINIAPP_DIST_DIR); `/` is not routed to it by the tunnel (a real phone showed 'Failed to load')
  miniApp: (base: string) => publicUrl(base, '/app/'),
  webhook: (base: string, secretPath: string) => publicUrl(base, `/tg/${secretPath}`),
  tree: (botUsername: string, treeId: string) => `https://t.me/${botUsername}?startapp=tree_${treeId}`,
};

export const REGIONS = [
  'toshkent_sh', 'toshkent_v', 'samarqand', 'buxoro', 'xorazm', 'navoiy', 'qashqadaryo',
  'surxondaryo', 'jizzax', 'sirdaryo', 'fargona', 'andijon', 'namangan', 'qoraqalpogiston',
] as const;
export type Region = (typeof REGIONS)[number];
