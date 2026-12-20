// Qorbobo (Secret Santa) in the bot: the group's join button, the invitation a person gets from it, the two notices (draw and reveal) in every language,
// and the refusals: a notice without a valid room id opens the Mini App with no room, a malformed code is never a join.
import { describe, expect, it } from 'vitest';
import { LANGS } from '@archajon/shared';
import { render, type QueuedNotification } from '../src/notifier.js';
import { views } from '../src/views.js';
import { BASE } from './helpers.js';

const ROOM = '5a000000-0000-4000-8000-000000000001';
const CODE = 'SEEDOPEN01';

describe('Qorbobo notices', () => {
  const notice = (kind: 'santa_drawn' | 'santa_revealed', payload: Record<string, unknown>, lang = 'uz'): QueuedNotification => ({ id: 1, userId: 9000000000001, kind, payload: { lang, ...payload } });

  it('the draw notice opens the room by its id, in every language, and says it is private', () => {
    for (const lang of LANGS) {
      const r = render(notice('santa_drawn', { roomId: ROOM, round: 1 }, lang), BASE, lang);
      expect(r?.text.length).toBeGreaterThan(10);
      expect(r?.buttons?.[0]?.[0]).toMatchObject({ text: expect.any(String), webApp: expect.stringContaining(`startapp=santa_${ROOM}`) });
    }
    expect(render(notice('santa_drawn', { roomId: ROOM }, 'uz'), BASE, 'uz')?.text).toMatch(/faqat sen/);
  });

  it('the reveal notice tells everyone the pairs are open, in every language', () => {
    for (const lang of LANGS) {
      const r = render(notice('santa_revealed', { roomId: ROOM }, lang), BASE, lang);
      expect(r?.text.length).toBeGreaterThan(10);
      expect((r?.buttons?.[0]?.[0] as { webApp?: string } | undefined)?.webApp).toContain(`startapp=santa_${ROOM}`);
    }
  });

  it('a notice without a valid room id still opens the Mini App, with no room parameter (negative: nothing is injected)', () => {
    for (const payload of [{}, { roomId: 'not-a-uuid' }, { roomId: `${ROOM}'; drop table` }, { roomId: 12 }]) {
      const r = render(notice('santa_drawn', payload), BASE, 'uz');
      expect((r?.buttons?.[0]?.[0] as { webApp?: string } | undefined)?.webApp).not.toContain('santa_');
      expect((r?.buttons?.[0]?.[0] as { webApp?: string } | undefined)?.webApp).not.toContain('drop');
    }
  });

  it('the group button and the private invitation carry only the 10-character code', () => {
    const g = views.santaGroup('uz', 'https://t.me/archajon_game', CODE);
    expect(g.buttons[0]![0]).toEqual({ text: expect.any(String), url: `https://t.me/archajon_game?start=santa_${CODE}`, style: 'primary' });
    const openFn = ((text: string, param?: string) => ({ text, webApp: BASE + (param ? '?startapp=' + param : '') })) as never;
    const j = views.santaJoin('ru', openFn, CODE);
    expect(j.text.length).toBeGreaterThan(10);
    expect(j.buttons[0]![0]).toMatchObject({ webApp: expect.stringContaining('startapp=santa_' + CODE) });
  });

  it('the private /sovga explains the game with a button, in every language', () => {
    for (const lang of LANGS) {
      const v = views.santaPrivate(lang, ((text: string, param?: string) => ({ text, webApp: `${BASE}${param ? `?startapp=${param}` : ''}` })) as never);
      expect(v.text.length).toBeGreaterThan(20);
      expect(v.buttons[0]![0]!.text.length).toBeGreaterThan(0);
    }
  });
});
