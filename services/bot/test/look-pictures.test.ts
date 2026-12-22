// The greeting look pictures (ARCHA.64 PR 2): the first send uploads the file; the next sends reuse Telegram's file_id; a stale file_id is uploaded again.
import { describe, expect, it } from 'vitest';
import { createLookPictures } from '../src/look-pictures.js';
import type { TelegramPort } from '../src/ports.js';

function fakeTg(fail: string | null = null) {
  const sent: string[] = [];
  const tg = { sendPhoto: async (_c: number, photo: string) => {
    sent.push(photo);
    if (fail && photo === fail) throw new Error('wrong file identifier');
    return photo.startsWith('file:') ? `FID${sent.length}` : photo;
  } } as unknown as TelegramPort;
  return { tg, sent };
}

describe('look pictures', () => {
  it('uploads once from the asset, then sends by the cached file_id', async () => {
    const { tg, sent } = fakeTg();
    const pics = createLookPictures(tg, '/assets');
    await pics.send(1, 'real', 'cap');
    await pics.send(1, 'real', 'cap');
    expect(sent[0]).toMatch(/^file:.*real\.png$/);
    expect(sent[1]).toBe('FID1');
  });
  it('a stale cached file_id is dropped and the picture uploaded again', async () => {
    const { tg, sent } = fakeTg();
    const pics = createLookPictures(tg, '/assets');
    await pics.send(1, 'night', '');   // caches FID1
    const bad = sent.length;
    (tg as unknown as { sendPhoto: unknown }).sendPhoto = (async (_c: number, photo: string) => {
      sent.push(photo);
      if (photo === 'FID1') throw new Error('wrong file identifier');
      return photo.startsWith('file:') ? 'FID2' : photo;
    });
    await pics.send(1, 'night', '');   // FID1 refused -> uploaded again
    expect(sent.slice(bad)).toEqual(['FID1', expect.stringMatching(/^file:.*night\.png$/)]);
  });
  it('a missing picture (no cache) is an error for the caller to handle', async () => {
    const tg = { sendPhoto: async () => { throw new Error('no file'); } } as unknown as TelegramPort;
    await expect(createLookPictures(tg, '/nope').send(1, 'aurora', '')).rejects.toThrow('no file');
  });
});

