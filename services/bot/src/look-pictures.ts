// The greeting look pictures (ARCHA.64): three static PNGs in assets/greeting-looks (services/bot/scripts/greeting-look-art.ts).
// The bot uploads each once; Telegram's file_id is cached per look for the life of the process, so the next send is no upload.
import { resolve } from 'node:path';
import type { GreetingLook } from '@archajon/shared';
import type { Button, TelegramPort } from './ports.js';

export const LOOK_ASSET_DIR = resolve(import.meta.dirname, '../assets/greeting-looks');

export interface LookPictures {
  /** sends the picture of `look` with the caption (and the buttons, if any); a failed cached file_id is dropped and the picture uploaded again */
  send(chatId: number, look: GreetingLook, caption: string, buttons?: Button[][]): Promise<void>;
  /** sends the pictures of the given looks as one album (one message, one notification), each with its own caption */
  album(chatId: number, items: { look: GreetingLook; caption: string }[]): Promise<void>;
}

export function createLookPictures(tg: TelegramPort, dir: string = LOOK_ASSET_DIR): LookPictures {
  const fileIds = new Map<GreetingLook, string>();
  const source = (look: GreetingLook) => fileIds.get(look) ?? `file:${resolve(dir, `${look}.png`)}`;
  const pictures: LookPictures = {
    async send(chatId, look, caption, buttons) {
      const cached = fileIds.get(look);
      try {
        const id = await tg.sendPhoto(chatId, source(look), caption, buttons);
        if (!cached && typeof id === 'string') fileIds.set(look, id);
      } catch (e) {
        if (!cached) throw e;
        fileIds.delete(look);   // the cached file_id is no longer usable: upload it again
        await pictures.send(chatId, look, caption, buttons);
      }
    },
    async album(chatId, items) {
      const cachedBefore = items.map((i) => fileIds.has(i.look));
      try {
        const ids = await tg.sendAlbum(chatId, items.map((i) => ({ photo: source(i.look), caption: i.caption })));
        items.forEach((i, k) => { const id = ids[k]; if (!cachedBefore[k] && typeof id === 'string') fileIds.set(i.look, id); });
      } catch (e) {
        if (!cachedBefore.some(Boolean)) throw e;
        for (const i of items) fileIds.delete(i.look);   // a cached file_id is refused: upload all of them again
        await pictures.album(chatId, items);
      }
    },
  };
  return pictures;
}
