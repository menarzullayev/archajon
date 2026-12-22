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


describe('each look sends its own asset (ARCHA.64 fix: the picture was the night one)', () => {
  it.each(['night', 'real', 'aurora'] as const)('%s uploads its own file, then reuses its own file_id', async (look) => {
    const { tg, sent } = fakeTg();
    const pics = createLookPictures(tg, '/assets');
    await pics.send(1, look, '');
    await pics.send(1, look, '');
    expect(sent[0]).toMatch(new RegExp(`file:.*${look}\\.png$`));
    expect(sent[1]).toBe('FID1');
  });
  it('the three looks never share one file_id', async () => {
    const { tg, sent } = fakeTg();
    const pics = createLookPictures(tg, '/assets');
    await pics.send(1, 'night', ''); await pics.send(1, 'real', ''); await pics.send(1, 'aurora', '');
    expect(new Set(sent.map((p) => p.split(/[\\/]/).pop())).size).toBe(3);
  });
});

describe('the look step sends one album of the three looks', () => {
  it('one sendAlbum call with the three assets, in order; the second time the cached file_ids', async () => {
    const albums: { photo: string; caption: string }[][] = [];
    const tg = { sendAlbum: async (_c: number, photos: { photo: string; caption: string }[]) => { albums.push(photos); return photos.map((p) => (p.photo.startsWith('file:') ? `FID-${p.photo.split(/[\\/]/).pop()}` : p.photo)); } } as unknown as TelegramPort;
    const pics = createLookPictures(tg, '/assets');
    const items = (['night', 'real', 'aurora'] as const).map((look) => ({ look, caption: look }));
    await pics.album(1, items);
    await pics.album(1, items);
    expect(albums).toHaveLength(2);
    expect(albums[0]!.map((p) => p.photo.split(/[\\/]/).pop())).toEqual(['night.png', 'real.png', 'aurora.png']);
    expect(albums[1]!.every((p) => p.photo.startsWith('FID-'))).toBe(true);
  });
});
