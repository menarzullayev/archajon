import { describe, expect, it } from 'vitest';
import { DICTS, LANGS, PLURALS, t, tn, type Key, type Lang } from '../src/index.js';

// Decisions 56-63 (MUHOKAMA-2026-12-19.md): the /start texts per state, the menu button names and "How it works". The behaviour is tested in services/bot/test/first-start.test.ts.
const placeholders = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();
const NEW: Record<string, string[]> = {
  startContinueK: ['{n}'], startTreeReady: [], startHasFriends: ['{n}'], startBest: ['{ball}', '{top}', '{total}'], startNextLevel: ['{level}', '{n}'], startAnonFriend: [], howText: [],
};

describe('decisions 56-63: the new /start texts exist in all 7 languages, really translated, with the right placeholders', () => {
  it.each(Object.keys(NEW) as Key[])('%s: the same placeholders everywhere, never the Uzbek copy', (k) => {
    for (const l of LANGS) {
      expect(placeholders(DICTS[l][k]), `${l}.${k}`).toEqual(NEW[k]);
      if (l !== 'uz') expect(DICTS[l][k], `${l}.${k} is not the Uzbek text`).not.toBe(DICTS.uz[k]);
      // every plural form keeps the level name where the text has one (the number placeholder is checked by i18n.test.ts)
      for (const [c, f] of Object.entries(PLURALS[l]?.[k] ?? {})) expect(f.includes('{level}'), `${l}.${k}.${c}`).toBe(NEW[k]!.includes('{level}'));
    }
  });
  it('the uz source is the decision text, word for word', () => {
    expect(t('uz', 'startContinueK').replace('{n}', '4')).toBe("✍️ Archang deyarli tayyor: yana 4 ta savol qoldi. Tugatsang, do'stlaringga yubora olasan.");
    expect(t('uz', 'startTreeReady')).toBe("🎄 Archang tayyor, lekin hali bo'sh. Havolani 3 ta yaqin do'stingga yoki guruhga yubor.");
    expect(`${t('uz', 'startHasFriends').replace('{n}', '7')} ${t('uz', 'startBest').replace('{top}', 'Jasur').replace('{ball}', '8').replace('{total}', '10')} ${t('uz', 'startNextLevel').replace('{n}', '3').replace('{level}', t('uz', 'uiLevelGold'))}`)
      .toBe("🎄 Archangda 7 ta shar! Seni eng yaxshi bilgan: Jasur (8/10). Yana 3 ta do'st — va archang Oltin bo'ladi.");
    expect(t('uz', 'startAnonFriend')).toBe("anonim do'st");
  });
  it('61: the points name and the points screen title carry ⭐ (🎯 is for guessing); only Arabic swaps the group emoji 🎅 for 🎉 (44)', () => {
    for (const l of LANGS) {
      expect(DICTS[l].btnMenuPoints, l).toMatch(/^⭐ /);
      expect(DICTS[l].ptsHome, l).toMatch(/^⭐ /);
      expect(DICTS[l].btnMenuGroup, l).toMatch(l === 'ar' ? /^🎉 / : /^🎅 /);
    }
  });
  it('56: the unknown-count text stays (a generic key), distinct from the counted one', () => {
    for (const l of LANGS) expect(DICTS[l].startContinue, l).not.toBe(DICTS[l].startContinueK);
  });
  it('plural forms follow the number in ru, en and ar (baubles, questions, friends left)', () => {
    const f = (l: Lang, k: Key, n: number) => tn(l, k, n).replace('{n}', String(n));
    expect(f('ru', 'startHasFriends', 1)).toBe('🎄 На твоей ёлке 1 шар!');
    expect(f('ru', 'startHasFriends', 2)).toBe('🎄 На твоей ёлке 2 шара!');
    expect(f('ru', 'startHasFriends', 5)).toBe('🎄 На твоей ёлке 5 шаров!');
    expect(f('ru', 'startHasFriends', 21)).toBe('🎄 На твоей ёлке 21 шар!');
    expect(f('en', 'startHasFriends', 1)).toBe('🎄 Your tree has 1 bauble!');
    expect(f('en', 'startHasFriends', 3)).toBe('🎄 Your tree has 3 baubles!');
    expect(f('ar', 'startHasFriends', 2)).toBe('🎄 على شجرتك كرتا زينة!');
    expect(f('ar', 'startHasFriends', 11)).toBe('🎄 على شجرتك 11 كرة زينة!');
    expect(f('ar', 'startContinueK', 10)).toContain('بقيت 10 أسئلة');
    expect(f('ar', 'startNextLevel', 15).startsWith('بقي 15 صديقًا')).toBe(true);
  });
});
