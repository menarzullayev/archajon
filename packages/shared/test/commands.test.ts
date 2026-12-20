import { describe, expect, it } from 'vitest';
import { BOT_PROFILE, CANONICAL_COMMANDS, COMMAND_ALIASES, COMMAND_MENU, GROUP_MENU, LANGS, PRIVATE_MENU, menuCommands } from '../src/index.js';

describe('ARCHA.65 command menu', () => {
  it('has 10 private and 4 group commands, every one in every language, /start /top /help /paysupport the same everywhere', () => {
    expect(PRIVATE_MENU).toHaveLength(10);
    expect(GROUP_MENU).toEqual(['qorbobo', 'sir', 'top', 'sovga']);
    for (const lang of LANGS) {
      expect(Object.keys(COMMAND_MENU[lang]).sort()).toEqual([...CANONICAL_COMMANDS].sort());
      for (const fixed of ['start', 'top', 'help', 'paysupport'] as const) expect(COMMAND_MENU[lang][fixed][0]).toBe(fixed);
    }
  });

  it('every name is a valid, unambiguous Telegram command', () => {
    const owners = new Map<string, string>();
    for (const lang of LANGS) {
      for (const c of CANONICAL_COMMANDS) {
        const name = COMMAND_MENU[lang][c][0];
        expect(name).toMatch(/^[a-z0-9_]{1,32}$/);
        if (owners.has(name)) expect(owners.get(name)).toBe(c);
        owners.set(name, c);
        expect(COMMAND_ALIASES.get(name)).toBe(c);
      }
    }
    for (const c of CANONICAL_COMMANDS) expect(COMMAND_ALIASES.get(c)).toBe(c);   // old Uzbek names keep working in every language
  });

  it('menuCommands keeps the menu order and drops skipped commands', () => {
    expect(menuCommands('en', 'private').map((c) => c.command)).toEqual(['start', 'tree', 'card', 'letters', 'points', 'top', 'language', 'help', 'paysupport', 'gift']);
    expect(menuCommands('ar', 'group').map((c) => c.command)).toEqual(['santa', 'asrar', 'top', 'hadiya']);
    expect(menuCommands('uz', 'private', ['ballar']).map((c) => c.command)).not.toContain('ballar');
  });
});

describe('ARCHA.65 bot profile texts', () => {
  it.each(LANGS)('%s fits the Telegram limits and points at the Start button', (lang) => {
    const p = BOT_PROFILE[lang];
    expect(p.description.length).toBeGreaterThan(100);
    expect(p.description.length).toBeLessThanOrEqual(512);
    expect(p.short.length).toBeGreaterThan(30);
    expect(p.short.length).toBeLessThanOrEqual(120);
    expect(p.description).toContain('Start');
    expect(p.description.startsWith('🎄 Archajon')).toBe(true);
  });

  it('uses the product terms: Maktublar, not Tilaklar, and no old «Archa» button hint', () => {
    expect(BOT_PROFILE.uz.description).toMatch(/maktub/i);
    expect(BOT_PROFILE.uz.description).not.toMatch(/tilak/i);
    for (const lang of LANGS) expect(BOT_PROFILE[lang].description).not.toContain('«Archa»');
  });
});
