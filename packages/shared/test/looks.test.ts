import { describe, expect, it } from 'vitest';
import {
  LOOKS, LOOK_ALL_ITEM, LOOK_CATEGORIES, LOOK_DEFAULTS, LOOK_PAID_ITEM_IDS, LOOK_PRICES, findLook, lookCatalogPrice, lookItemId,
  lookProductPrice, ownsLook, parseLookItemId, resolveLook, type LookCategory,
} from '../src/index.js';

describe('tree workshop looks: catalogue', () => {
  it('every category has exactly the agreed looks, tiers and one free default', () => {
    expect([...LOOK_CATEGORIES]).toEqual(['theme', 'sky', 'star', 'icons']);
    expect(Object.fromEntries(LOOK_CATEGORIES.map((c) => [c, LOOKS[c].map((i) => [i.id, i.tier])]))).toEqual({
      theme: [['night', 'free'], ['glass', 'free'], ['aurora', 'regular'], ['bento', 'regular'], ['clay', 'rare'], ['light', 'regular']],
      sky: [['aurora', 'free'], ['moon', 'free'], ['realistic', 'rare'], ['thin', 'regular'], ['backlight', 'regular'], ['none', 'regular'], ['silver', 'friends'], ['gold', 'friends'], ['diamond', 'friends']],
      star: [['particles', 'free'], ['classic', 'free'], ['crystal', 'rare'], ['beacon', 'regular'], ['neon', 'rare'], ['snowflake', 'regular'], ['crescent', 'regular']],
      icons: [['duotone', 'free'], ['line', 'free'], ['material', 'regular'], ['fluent', 'regular'], ['phosphor', 'regular']],
    });
    for (const c of LOOK_CATEGORIES) {
      const defaults = LOOKS[c].filter((i) => i.default);
      expect(defaults, c).toHaveLength(1);
      expect(defaults[0]!.tier, c).toBe('free');
      expect(LOOK_DEFAULTS[c], c).toBe(defaults[0]!.id);
    }
    expect(LOOK_DEFAULTS).toEqual({ theme: 'night', sky: 'aurora', star: 'particles', icons: 'duotone' });
  });

  it('the rare looks are exactly theme clay, sky realistic, star crystal and star neon; every other paid look is regular', () => {
    const rare = LOOK_CATEGORIES.flatMap((c) => LOOKS[c].filter((i) => i.tier === 'rare').map((i) => lookItemId(c, i.id))).sort();
    expect(rare).toEqual(['look_sky_realistic', 'look_star_crystal', 'look_star_neon', 'look_theme_clay'].sort());
    for (const c of LOOK_CATEGORIES) for (const i of LOOKS[c]) expect(['free', 'regular', 'rare', 'friends']).toContain(i.tier);
  });

  it('item ids are look_<category>_<id>; the same look id in two categories is two different items', () => {
    expect(lookItemId('theme', 'aurora')).toBe('look_theme_aurora');
    expect(lookItemId('sky', 'aurora')).toBe('look_sky_aurora');
    expect(parseLookItemId('look_theme_aurora')).toEqual({ category: 'theme', id: 'aurora', tier: 'regular', default: false, itemId: 'look_theme_aurora' });
    expect(parseLookItemId('look_sky_aurora')).toEqual({ category: 'sky', id: 'aurora', tier: 'free', default: true, itemId: 'look_sky_aurora' });
    expect(parseLookItemId('look_theme_clay')?.tier).toBe('rare');
    expect(parseLookItemId(LOOK_ALL_ITEM)).toBeNull();
    expect(parseLookItemId('look_theme_nope')).toBeNull();
    expect(parseLookItemId('look_nope_night')).toBeNull();
    expect(parseLookItemId('pack_5')).toBeNull();
    expect(findLook('theme', 'clay')?.tier).toBe('rare');
    expect(findLook('nope', 'clay')).toBeUndefined();
  });

  it('the paid items list is every regular and rare look plus look_all, and free looks are not for sale', () => {
    const paid = LOOK_CATEGORIES.flatMap((c) => LOOKS[c].filter((i) => i.tier === 'regular' || i.tier === 'rare').map((i) => lookItemId(c, i.id)));
    expect([...LOOK_PAID_ITEM_IDS].sort()).toEqual([...paid, LOOK_ALL_ITEM].sort());
    for (const c of LOOK_CATEGORIES) for (const i of LOOKS[c].filter((x) => x.tier === 'free')) {
      expect(lookProductPrice(lookItemId(c, i.id)), `${c}:${i.id}`).toBeNull();
      expect(LOOK_PAID_ITEM_IDS).not.toContain(lookItemId(c, i.id));
    }
    expect(lookProductPrice('look_theme_nope')).toBeNull();
  });

  it('prices: regular 25 Stars / 6 points, rare 50 Stars / 12 points, look_all 149 Stars / 36 points', () => {
    expect(LOOK_PRICES).toEqual({ regular: { stars: 25, points: 6 }, rare: { stars: 50, points: 12 }, all: { stars: 149, points: 36 } });
    expect(lookCatalogPrice('free')).toEqual({ stars: 0, points: 0 });
    expect(lookCatalogPrice('regular')).toEqual({ stars: 25, points: 6 });
    expect(lookCatalogPrice('rare')).toEqual({ stars: 50, points: 12 });
    expect(lookProductPrice('look_theme_aurora')).toEqual({ stars: 25, points: 6 });
    expect(lookProductPrice('look_theme_clay')).toEqual({ stars: 50, points: 12 });
    expect(lookProductPrice(LOOK_ALL_ITEM)).toEqual({ stars: 149, points: 36 });
  });
});

describe('tree workshop looks: ownership and selection', () => {
  it('free looks belong to everyone; paid looks need their own entitlement, look_all or active Pro', () => {
    expect(ownsLook([], false, 'theme', 'night')).toBe(true);
    expect(ownsLook([], false, 'theme', 'aurora')).toBe(false);
    expect(ownsLook([], false, 'theme', 'clay')).toBe(false);
    expect(ownsLook(['look_theme_clay'], false, 'theme', 'clay')).toBe(true);
    expect(ownsLook(['look_theme_clay'], false, 'theme', 'aurora')).toBe(false);
    expect(ownsLook(['look_all'], false, 'theme', 'clay')).toBe(true);
    expect(ownsLook(['look_all'], false, 'star', 'neon')).toBe(true);
    expect(ownsLook(['look_all'], false, 'sky', 'realistic')).toBe(true);
    expect(ownsLook(['look_all'], false, 'icons', 'phosphor')).toBe(true);
    expect(ownsLook([], true, 'star', 'crystal')).toBe(true);
    expect(ownsLook(['look_all'], false, 'theme', 'nope')).toBe(false);
  });

  it('idea 50: friends skies open at the tree level counts (3, 10, 25), are never sold alone, and Pro or look_all open them too', () => {
    expect(LOOKS.sky.filter((i) => i.tier === 'friends').map((i) => [i.id, i.friends])).toEqual([['silver', 3], ['gold', 10], ['diamond', 25]]);
    expect(ownsLook([], false, 'sky', 'silver', 2)).toBe(false);
    expect(ownsLook([], false, 'sky', 'silver', 3)).toBe(true);
    expect(ownsLook([], false, 'sky', 'gold', 9)).toBe(false);
    expect(ownsLook([], false, 'sky', 'gold', 10)).toBe(true);
    expect(ownsLook([], false, 'sky', 'diamond', 24)).toBe(false);
    expect(ownsLook([], false, 'sky', 'diamond', 25)).toBe(true);
    expect(ownsLook([], false, 'sky', 'diamond')).toBe(false);          // no count given: nothing earned
    expect(ownsLook([], true, 'sky', 'diamond', 0)).toBe(true);         // Pro: "everything unlocked"
    expect(ownsLook([LOOK_ALL_ITEM], false, 'sky', 'diamond', 0)).toBe(true);
    for (const id of ['silver', 'gold', 'diamond']) {
      expect(LOOK_PAID_ITEM_IDS, id).not.toContain(lookItemId('sky', id));
      expect(lookProductPrice(lookItemId('sky', id)), id).toBeNull();
      expect(lookCatalogPrice('friends')).toEqual({ stars: 0, points: 0 });
    }
    expect(resolveLook({ sky: 'gold' }, [], false, 9).sky).toBe('aurora');
    expect(resolveLook({ sky: 'gold' }, [], false, 10).sky).toBe('gold');
  });

  it('resolveLook keeps a saved look only while it is owned and falls back to the default otherwise (also after Pro ends)', () => {
    expect(resolveLook(undefined, [], false)).toEqual(LOOK_DEFAULTS);
    expect(resolveLook('garbage', [], false)).toEqual(LOOK_DEFAULTS);
    expect(resolveLook({ theme: 'glass', sky: 'moon' }, [], false)).toEqual({ theme: 'glass', sky: 'moon', star: 'particles', icons: 'duotone' });
    expect(resolveLook({ theme: 'clay' }, [], true)).toEqual({ theme: 'clay', sky: 'aurora', star: 'particles', icons: 'duotone' });
    expect(resolveLook({ theme: 'clay' }, ['look_theme_clay'], false).theme).toBe('clay');
    expect(resolveLook({ theme: 'clay' }, ['look_all'], false).theme).toBe('clay');
    expect(resolveLook({ theme: 'clay', sky: 'realistic' }, ['look_theme_clay'], false)).toEqual({ theme: 'clay', sky: 'aurora', star: 'particles', icons: 'duotone' });
    expect(resolveLook({ theme: 'clay', star: 'crystal' }, ['look_theme_clay'], true)).toEqual({ theme: 'clay', sky: 'aurora', star: 'crystal', icons: 'duotone' });
    // Pro was active when the selection was saved; it ended, so the paid looks fall back to the free defaults
    expect(resolveLook({ theme: 'clay', sky: 'realistic', star: 'neon', icons: 'phosphor' }, [], false)).toEqual(LOOK_DEFAULTS);
    expect(resolveLook({ theme: 42, sky: null, star: ['x'], icons: 'line' }, [], false)).toEqual({ theme: 'night', sky: 'aurora', star: 'particles', icons: 'line' });
  });
});
