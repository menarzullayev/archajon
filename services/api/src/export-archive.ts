import { strToU8, zipSync } from 'fflate';
import { DICTS, type Lang } from '@archajon/shared';

/** B4: the export as a ZIP for the bot chat: the data (archajon-data.json) and a short human-readable README in the person's language. */
export function exportArchive(json: Uint8Array, lang: Lang, date: string): Uint8Array {
  const readme = DICTS[lang].exportReadme.replace('{date}', date);
  return zipSync({ 'archajon-data.json': json, 'README.txt': strToU8(readme) }, { level: 6 });
}
