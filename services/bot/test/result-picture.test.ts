import { describe, expect, it } from 'vitest';
import { createNotifier, type QueuedNotification } from '../src/notifier.js';

// idea 2+3: the owner's picture is sent as a photo of the finished job, with the caption; a missing picture port fails the push (never a text).
const note = (kind: string, payload: Record<string, unknown>): QueuedNotification => ({ id: 1, userId: 42, kind, payload });

function harness(picture?: { fetch: (u: number, j: string) => Promise<Uint8Array>; send: (c: number, b: Uint8Array, cap: string) => Promise<void> }) {
  const finished: Array<[number, string, string | undefined]> = [];
  const texts: string[] = [];
  let queue: QueuedNotification[] = [note('result_picture', { jobId: '00000000-0000-4000-8000-000000000001', lang: 'en' })];
  const notifier = createNotifier({
    store: {
      claim: async () => { const q = queue; queue = []; return q; },
      finish: async (id: number, status: string, error?: string) => { finished.push([id, status, error]); },
    } as never,
    tg: { sendMessage: async (_c: number, text: string) => { texts.push(text); }, setMenuButton: async () => {} } as never,
    baseUrl: 'https://example.test',
    ...(picture ? { picture } : {}),
  });
  return { notifier, finished, texts };
}

describe('result picture push (idea 2+3)', () => {
  it('fetches the PNG of its own job and sends it as a photo with the caption; the text path is not used', async () => {
    const sent: Array<[number, number, string]> = [];
    const h = harness({
      fetch: async (u, j) => { expect(j).toBe('00000000-0000-4000-8000-000000000001'); return new Uint8Array([137, 80, 78, 71]); },
      send: async (c, b, cap) => { sent.push([c, b.length, cap]); },
    });
    await h.notifier.drain();
    expect(sent).toHaveLength(1);
    expect(sent[0]![0]).toBe(42);
    expect(sent[0]![2]).toContain('🎄');
    expect(h.texts).toHaveLength(0);
    expect(h.finished[0]![1]).toBe('sent');
  });
  it('without the picture port the push is failed, not sent as text', async () => {
    const h = harness(undefined);
    await h.notifier.drain();
    expect(h.texts).toHaveLength(0);
    expect(h.finished[0]![1]).toBe('failed');
  });
});
