// Owner decision 81: the group game's texts and numbers.
import { describe, expect, it } from 'vitest';
import { GROUP_GAME, GROUP_GAME_POINTS, GROUP_GAME_TEXT, LANGS, ggFill, type GroupGameTexts } from '../src/index.js';

const keys = Object.keys(GROUP_GAME_TEXT.uz) as (keyof GroupGameTexts)[];
const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();

describe('group game texts', () => {
  it('every language has every key, non-empty, with the same placeholders as Uzbek', () => {
    for (const l of LANGS) {
      expect(Object.keys(GROUP_GAME_TEXT[l]).sort(), l).toEqual([...keys].sort());
      for (const k of keys) {
        expect(GROUP_GAME_TEXT[l][k].trim().length, `${l}.${k}`).toBeGreaterThan(0);
        expect(holes(GROUP_GAME_TEXT[l][k]), `${l}.${k}`).toEqual(holes(GROUP_GAME_TEXT.uz[k]));
      }
    }
  });
  it('a toast fits Telegram\'s 200 characters even with a 40-character name; a button label stays short', () => {
    for (const l of LANGS) for (const k of keys.filter((q) => q.startsWith('t') && q[1]! === q[1]!.toUpperCase())) {
      expect(ggFill(GROUP_GAME_TEXT[l][k], { name: 'x'.repeat(40), n: 3 }).length, `${l}.${k}`).toBeLessThanOrEqual(200);
    }
    for (const l of LANGS) for (const k of ['btnJoin', 'btnBegin'] as const) expect(GROUP_GAME_TEXT[l][k].length, `${l}.${k}`).toBeLessThanOrEqual(24);
  });
  it('Kazakh and Tajik are written in Cyrillic, with no Latin words except the brand and the /qorbobo command', () => {
    for (const l of ['kk', 'tg'] as const) for (const k of keys) {
      const rest = GROUP_GAME_TEXT[l][k].replace(/Archajon|\/qorbobo|\{\w+\}/g, '');
      expect(rest, `${l}.${k}`).not.toMatch(/[A-Za-z]/);
    }
  });
  it('informal "you": Russian has no capitalised Вы, Uzbek no "siz"', () => {
    for (const k of keys) { expect(GROUP_GAME_TEXT.ru[k]).not.toMatch(/\bВы\b|\bВам\b|\bВаш/); expect(GROUP_GAME_TEXT.uz[k].toLowerCase()).not.toMatch(/\bsiz\b|\bsizning\b/); }
  });
  it('Arabic names the /santa command (decision 64), the others /qorbobo', () => {
    expect(GROUP_GAME_TEXT.ar.ended).toContain('/santa');
    expect(GROUP_GAME_TEXT.ar.ended).not.toContain('/qorbobo');
    for (const l of LANGS.filter((q) => q !== 'ar')) expect(GROUP_GAME_TEXT[l].ended).toContain('/qorbobo');
  });
  it('a name with $& or {n} in it is never interpreted', () => {
    expect(ggFill('{name} | {n}', { name: '$& {n}', n: 3 })).toBe('$& {n} | 3');
  });
});

describe('group game numbers', () => {
  it('the owner\'s rules: 3+ players, 5 rounds, 30 s guesses, 10 minutes idle, points 5/3/1', () => {
    expect([GROUP_GAME.minPlayers, GROUP_GAME.rounds, GROUP_GAME.guessSeconds, GROUP_GAME.idleMinutes]).toEqual([3, 5, 30, 10]);
    expect(GROUP_GAME_POINTS).toEqual({ 1: 5, 2: 3, 3: 1 });
  });
});
