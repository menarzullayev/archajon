// The greeting look pictures (ARCHA.64 PR 2): three static PNGs in assets/greeting-looks, rendered once offline (services/worker/scripts/render-look-pictures.ts).
// The bot uploads each once; Telegram's file_id is cached per look for the life of the process, so the next send is no upload.
import { resolve } from 'node:path';
import type { GreetingLook } from '@archajon/shared';
import type { Button } from './ports.js';
import type { TelegramPort } from './ports.js';

export const LOOK_ASSET_DIR = resolve(import.meta.dirname, '../assets/greeting-looks');

export interface LookPictures {
  /** sends the picture of `look` with the caption (and the buttons, if any); a failed cached file_id is dropped and the picture uploaded again */
  send(chatId: number, look: GreetingLook, caption: string, buttons?: Button[][]): Promise<void>;
}

export function createLookPictures(tg: TelegramPort, dir: string = LOOK_ASSET_DIR): LookPictures {
  const fileIds = new Map<GreetingLook, string>();
  return {
    async send(chatId, look, caption, buttons) {
      const cached = fileIds.get(look);
      try {
        const id = await tg.sendPhoto(chatId, cached ?? `file:${resolve(dir, `${look}.png`)}`, caption, buttons);
        if (!cached && typeof id === 'string') fileIds.set(look, id);
      } catch (e) {
        if (!cached) throw e;
        fileIds.delete(look);   // the cached file_id is no longer usable: upload it again next time
        await this.send(chatId, look, caption, buttons);
      }
    },
  };
}
