import { describe, expect, it } from 'vitest';
import { AVATAR_CACHE_MAX, AVATAR_CACHE_TTL_MS, AvatarCache, pickPhotoFileId, telegramAvatarPort } from '../src/avatars.ts';

describe('pickPhotoFileId', () => {
  it('chooses the smallest size at least 160 px on both sides', () => {
    const photos = [[
      { file_id: 'small', width: 90, height: 90 },
      { file_id: 'big', width: 640, height: 640 },
      { file_id: 'mid', width: 160, height: 160 },
      { file_id: 'wide', width: 320, height: 120 },
    ]];
    expect(pickPhotoFileId(photos)).toBe('mid');
    expect(pickPhotoFileId([])).toBeNull();
    expect(pickPhotoFileId([[]])).toBeNull();
    expect(pickPhotoFileId([[{ file_id: 'tiny', width: 80, height: 80 }]])).toBe('tiny');
  });
});

describe('telegramAvatarPort', () => {
  const token = '123456:SECRET-test-token';
  const calls: { url: string; init?: RequestInit | undefined }[] = [];
  const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    calls.push({ url: u, init });
    if (u.endsWith('/getUserProfilePhotos')) {
      return new Response(JSON.stringify({ ok: true, result: { total_count: 1, photos: [[
        { file_id: 'small', width: 90, height: 90 },
        { file_id: 'mid', width: 160, height: 160 },
        { file_id: 'big', width: 320, height: 320 },
      ]] } }), { status: 200 });
    }
    if (u.endsWith('/getFile')) {
      return new Response(JSON.stringify({ ok: true, result: { file_id: 'mid', file_path: 'photos/file_1.jpg' } }), { status: 200 });
    }
    if (u === `https://api.telegram.org/file/bot${token}/photos/file_1.jpg`) {
      return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 8, 7]), { status: 200 });
    }
    return new Response('no', { status: 404 });
  }) as typeof fetch;

  it('asks for one photo of the Telegram user, takes the 160 px file and downloads its bytes', async () => {
    calls.length = 0;
    const port = telegramAvatarPort(token, fakeFetch);
    const bytes = await port.fetchPhoto(42);
    expect([...bytes!]).toEqual([0xff, 0xd8, 0xff, 0xe0, 9, 8, 7]);
    expect(calls).toHaveLength(3);
    expect(JSON.parse(String(calls[0]!.init?.body))).toEqual({ user_id: 42, limit: 1 });
    expect(JSON.parse(String(calls[1]!.init?.body))).toEqual({ file_id: 'mid' });
  });

  it('no photo or a Telegram failure is null', async () => {
    const empty = (async (url: string | URL | Request) => {
      if (String(url).endsWith('/getUserProfilePhotos')) return new Response(JSON.stringify({ ok: true, result: { total_count: 0, photos: [] } }), { status: 200 });
      return new Response('no', { status: 500 });
    }) as typeof fetch;
    expect(await telegramAvatarPort(token, empty).fetchPhoto(7)).toBeNull();
    const down = (async () => { throw new Error(`network down for bot${token}`); }) as typeof fetch;
    expect(await telegramAvatarPort(token, down).fetchPhoto(7)).toBeNull();
  });
});

describe('AvatarCache', () => {
  it('is an LRU of at most 500 entries and forgets entries after 6 hours', () => {
    let now = 1_000;
    const cache = new AvatarCache(() => now);
    const bytes = new Uint8Array([1]);
    cache.set(1, bytes);
    expect(cache.get(1)).toBe(bytes);
    expect(cache.get(2)).toBeUndefined();
    cache.set(2, null);
    expect(cache.get(2)).toBeNull();
    for (let k = 3; k <= AVATAR_CACHE_MAX + 2; k++) cache.set(k, null);
    expect(cache.size).toBe(AVATAR_CACHE_MAX);
    expect(cache.get(1)).toBeUndefined();   // evicted as the oldest
    expect(cache.get(2)).toBeUndefined();
    expect(cache.get(AVATAR_CACHE_MAX + 2)).toBeNull();
    now += AVATAR_CACHE_TTL_MS + 1;
    expect(cache.get(AVATAR_CACHE_MAX + 2)).toBeUndefined();
  });
});
