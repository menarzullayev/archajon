import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Lang } from './i18n.js';

/**
 * Owner 2026-12-20: the first message carries an animated brand banner with the days to New Year drawn in, one per language
 * and day: `banner-<lang>-<days>.mp4`, and `banner-<lang>.mp4` without the countdown. The first send uploads the file;
 * Telegram's file_id is then kept in `file_ids.json` next to the files, so every later send is a file_id only.
 */
export interface BannerPick { key: string; animation: string; cached: boolean }
export interface BannerStore {
  pick(lang: Lang, days: number | null): BannerPick | null;
  remember(key: string, fileId: string): void;
  forget(key: string): void;
}

export function bannerStore(dir: string): BannerStore {
  const idsPath = join(dir, 'file_ids.json');
  let ids: Record<string, string> = {};
  try { ids = JSON.parse(readFileSync(idsPath, 'utf8')) as Record<string, string>; } catch { /* first run: none uploaded yet */ }
  const save = () => { try { writeFileSync(idsPath, JSON.stringify(ids, null, 1)); } catch { /* the cache is an optimisation: a later send uploads again */ } };
  const has = (key: string) => !!ids[key] || existsSync(join(dir, key));
  return {
    pick(lang, days) {
      const exact = `banner-${lang}${days === null ? '' : `-${days}`}.mp4`;
      // a day without its own file (e.g. more than 13 days left) shows the banner without the countdown
      const key = has(exact) ? exact : `banner-${lang}.mp4`;
      if (!has(key)) return null;
      const id = ids[key];
      return id ? { key, animation: id, cached: true } : { key, animation: `file:${join(dir, key)}`, cached: false };
    },
    remember(key, fileId) { ids[key] = fileId; save(); },
    forget(key) { if (ids[key]) { delete ids[key]; save(); } },
  };
}
