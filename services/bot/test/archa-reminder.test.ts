import { describe, expect, it } from 'vitest';
import { NOTIFICATION_KINDS, STOP_KINDS, render } from '../src/notifier.js';

const BASE = 'https://app.test';
const TREE = '0b5d2c1e-7a3f-4d9b-8e21-5c6a7b8d9e0f';

// decision 100: the daily reminder opens the right screen: the resume draft (no parameter) or the tree page (startapp=tree_<id>)
describe('archa reminder push', () => {
  it('is a known kind and /stop silences it', () => {
    expect(NOTIFICATION_KINDS).toContain('archa_reminder');
    expect(STOP_KINDS).toContain('archa_reminder');
  });

  it('an unfinished draft: short text and a button to the Mini App without a parameter', () => {
    const r = render({ id: 1, userId: 1, kind: 'archa_reminder', payload: { lang: 'uz', draft: true, treeId: null } }, BASE)!;
    expect(r.text).toBe("Archang yarim qolgan. Davom ettirsang, tez tugatasan 🎄");
    const url = (r.buttons![0]![0] as { webApp?: string }).webApp!;
    expect(url.startsWith(BASE)).toBe(true);
    expect(url).not.toContain('startapp=');
  });

  it('a tree that is not full: the button opens that tree (startapp=tree_<id>)', () => {
    const r = render({ id: 2, userId: 1, kind: 'archa_reminder', payload: { lang: 'en', draft: false, treeId: TREE } }, BASE)!;
    expect(r.text).toBe('Your tree still has empty spots. Share it so friends can answer 🎄');
    expect((r.buttons![0]![0] as { webApp?: string }).webApp!).toContain(`startapp=tree_${TREE}`);
  });

  it('every language has its own text for both variants', () => {
    for (const lang of ['uz', 'en', 'ru', 'kk', 'tg', 'tr', 'ar'] as const) {
      const draft = render({ id: 3, userId: 1, kind: 'archa_reminder', payload: { draft: true } }, BASE, lang)!;
      const tree = render({ id: 4, userId: 1, kind: 'archa_reminder', payload: { draft: false, treeId: TREE } }, BASE, lang)!;
      expect(draft.text.length).toBeGreaterThan(10);
      expect(tree.text.length).toBeGreaterThan(10);
      expect(draft.text).not.toBe(tree.text);
    }
  });
});
