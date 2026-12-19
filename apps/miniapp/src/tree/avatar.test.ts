// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ballContent, firstLetter, loadFriendAvatar, type AvatarDeps } from './avatar.ts';

function fakeContext() {
  return {
    save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), clip: vi.fn(), drawImage: vi.fn(),
    fillRect: vi.fn(), fillText: vi.fn(), strokeText: vi.fn(), stroke: vi.fn(), clearRect: vi.fn(),
    globalCompositeOperation: 'source-over', fillStyle: '', strokeStyle: '', lineWidth: 1,
    font: '', textAlign: 'center', textBaseline: 'middle',
  };
}

const jpeg = () => new Response(new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])], { type: 'image/jpeg' }), { status: 200 });

function deps(fetchImpl: typeof fetch, extra: Partial<AvatarDeps> = {}): AvatarDeps {
  return {
    fetch: fetchImpl,
    baseUrl: 'http://api.test',
    token: () => 'sess-token',
    loadImage: async () => ({ image: {} as CanvasImageSource, width: 100, height: 100 }),
    ...extra,
  };
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeContext() as never);
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('friend avatar inside the ball', () => {
  it('a friend with a photo requests its texture with the session token and gets a photo texture', async () => {
    const fetchImpl = vi.fn(async () => jpeg()) as unknown as typeof fetch;
    const tex = await loadFriendAvatar({ photo: '/v1/trees/00000000-0000-4000-8000-000000000001/avatars/7' }, { size: 128, deps: deps(fetchImpl) });
    expect(tex).not.toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(url).toBe('http://api.test/v1/trees/00000000-0000-4000-8000-000000000001/avatars/7');
    expect((init as RequestInit).headers).toEqual({ authorization: 'Bearer sess-token' });
    expect(ballContent({ photo: '/v1/trees/00000000-0000-4000-8000-000000000001/avatars/7' }, tex)).toBe('photo');
  });

  it('a 404 leaves the gold ball with the first letter of the name', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ error: 'NOT_FOUND' }), { status: 404 })) as unknown as typeof fetch;
    const tex = await loadFriendAvatar({ photo: '/v1/trees/00000000-0000-4000-8000-000000000001/avatars/8' }, { size: 128, deps: deps(fetchImpl) });
    expect(tex).toBeNull();
    expect(ballContent({ photo: '/v1/trees/00000000-0000-4000-8000-000000000001/avatars/8' }, tex)).toBe('letter');
    expect(firstLetter('  dilnoza')).toBe('D');
  });

  it('a hidden name requests no photo and keeps the anonymous gold ball', async () => {
    const fetchImpl = vi.fn(async () => jpeg()) as unknown as typeof fetch;
    const tex = await loadFriendAvatar({ photo: '/v1/trees/00000000-0000-4000-8000-000000000001/avatars/9', hidden: true }, { size: 128, deps: deps(fetchImpl) });
    expect(tex).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(ballContent({ photo: '/v1/trees/00000000-0000-4000-8000-000000000001/avatars/9', hidden: true }, null)).toBe('anon');
  });

  it('weak-device mode still loads the photo, at 64 px', async () => {
    const fetchImpl = vi.fn(async () => jpeg()) as unknown as typeof fetch;
    let canvas: HTMLCanvasElement | null = null;
    const tex = await loadFriendAvatar({ photo: '/v1/trees/00000000-0000-4000-8000-000000000001/avatars/10' }, {
      size: 64,
      deps: deps(fetchImpl, { createCanvas: () => { canvas = document.createElement('canvas'); return canvas; } }),
    });
    expect(tex).not.toBeNull();
    expect(canvas!.width).toBe(64);
    expect(canvas!.height).toBe(64);
  });
});
