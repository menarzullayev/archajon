import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { InputFile } from 'grammy';
import { bannerStore } from '../src/banner.js';
import { grammyTelegram } from '../src/http-ports.js';
import { U, msg, setup, uid } from './helpers.js';

// Owner 2026-12-20: the /start brand banner, one file per language and day, uploaded once and then sent by file_id.
const dir = () => {
  const d = mkdtempSync(join(tmpdir(), 'banners-'));
  for (const f of ['banner-uz.mp4', 'banner-uz-12.mp4', 'banner-ru.mp4']) writeFileSync(join(d, f), 'x');
  return d;
};

describe('bannerStore', () => {
  it('picks the exact day, falls back to the banner without a countdown, and has nothing for a language without files', () => {
    const d = dir(); const s = bannerStore(d);
    expect(s.pick('uz', 12)).toEqual({ key: 'banner-uz-12.mp4', animation: `file:${join(d, 'banner-uz-12.mp4')}`, cached: false });
    expect(s.pick('uz', 30)?.key).toBe('banner-uz.mp4');
    expect(s.pick('uz', null)?.key).toBe('banner-uz.mp4');
    expect(s.pick('ru', 12)?.key).toBe('banner-ru.mp4');
    expect(s.pick('ar', 12)).toBeNull();
  });
  it('remembers the file_id on disk (a restart keeps it) and forgets a stale one', () => {
    const d = dir();
    bannerStore(d).remember('banner-uz-12.mp4', 'FID1');
    const again = bannerStore(d);
    expect(again.pick('uz', 12)).toEqual({ key: 'banner-uz-12.mp4', animation: 'FID1', cached: true });
    again.forget('banner-uz-12.mp4');
    expect(JSON.parse(readFileSync(join(d, 'file_ids.json'), 'utf8'))).toEqual({});
    expect(again.pick('uz', 12)?.cached).toBe(false);
  });
});

describe('/start sends the day\'s banner', () => {
  const d = dir();
  const h = setup({ lang: null, banners: bannerStore(d), now: new Date('2026-12-20T07:00:00Z'), commandsPerMinute: 1000 });
  afterAll(async () => { await h.sql.end(); });
  it('uploads the file the first time, then reuses the file_id; a failed cached send drops the id and falls back to text', async () => {
    const a = { ...U, id: uid() };
    await h.deliver(msg('/start', { from: a }));
    expect(h.tg.animations.at(-1)!.animation).toBe(`file:${join(d, 'banner-uz-12.mp4')}`);   // Tashkent: 12 days to New Year
    const b = { ...U, id: uid() };
    await h.deliver(msg('/start', { from: b }));
    expect(h.tg.animations.at(-1)!.animation).toMatch(/^uploaded-/);
    h.tg.failAnimation = new Error('400 wrong file identifier');
    const c = { ...U, id: uid() };
    await h.deliver(msg('/start', { from: c }));
    expect(h.tg.sent.at(-1)!.chatId).toBe(c.id);   // text only
    h.tg.failAnimation = null;
    expect(bannerStore(d).pick('uz', 12)?.cached).toBe(false);
  });
});

describe('the Telegram adapter uploads a local banner', () => {
  it('sends `file:<path>` as an InputFile and returns the file_id Telegram gave it; a file_id is passed through as is', async () => {
    const seen: unknown[] = [];
    const api = { sendAnimation: async (_c: number, animation: unknown) => { seen.push(animation); return { animation: { file_id: 'FID-new' } } as never; } } as never;
    const tgp = grammyTelegram(api);
    expect(await tgp.sendAnimation(1, 'file:/tmp/banner-uz-12.mp4', 'c')).toBe('FID-new');
    expect(seen[0]).toBeInstanceOf(InputFile);
    await tgp.sendAnimation(1, 'FID-old', 'c');
    expect(seen[1]).toBe('FID-old');
  });
});
