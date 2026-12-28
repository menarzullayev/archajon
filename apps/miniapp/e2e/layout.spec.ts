import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { MORE_SCREENS, SCREENS, SHEETS, chooseLook, type ShotScreen } from './screens.ts';

// TEST3-rtl-visual-gate (owner decision 107): on every screen, in Uzbek, Russian (long words) and Arabic (right to left), every label and control
// is inside the viewport, no two of them overlap, and a control's text stays inside the control. Measured from bounding boxes, no pictures.
const LANGS = ['uz', 'ru', 'ar'] as const;
const PHONE = { width: 360, height: 650 }; // a small phone with Telegram's header

/** Problems found on the page as it is scrolled now. `edge`: which pinned bars the page's own content must stay clear of (the bottom bar at the end of the scroll, the top one at its start). */
function measure([edge, W, H]: ['top' | 'bottom', number, number]): string[] {
  type Box = { l: number; t: number; r: number; b: number };
  type Item = { el: Element; owner: Element | null; name: string; box: Box; layer: Element | null };
  const CONTROL = 'a[href],button,input,textarea,select,[role=button],[role=radio],[role=switch],[role=checkbox],[role=tab]';
  const problems = new Set<string>();
  // an open sheet makes everything behind it inert: measure the sheet alone
  const root = [...document.querySelectorAll('[role=dialog]')].at(-1) ?? document.body;
  const toBox = (r: DOMRect): Box => ({ l: r.left, t: r.top, r: r.right, b: r.bottom });
  const cut = (a: Box, b: Box): Box => ({ l: Math.max(a.l, b.l), t: Math.max(a.t, b.t), r: Math.min(a.r, b.r), b: Math.min(a.b, b.b) });
  const shown = (b: Box) => b.r - b.l > 1 && b.b - b.t > 1;
  const around = (el: Element | null, test: (s: CSSStyleDeclaration, e: Element) => boolean): Element | null => {
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) if (test(getComputedStyle(e), e)) return e;
    return null;
  };
  const visible = (el: Element) => !el.closest('.orn-label.hidden, .orn-place.hidden') && el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !around(el, (s) => (s.clipPath !== 'none' && s.position === 'absolute' && s.width === '1px') || s.clip === 'rect(0px, 0px, 0px, 0px)');
  const pinned = (el: Element) => around(el, (s) => s.position === 'fixed' || s.position === 'sticky');
  /** What is left of `box` inside its clipping ancestors; `sideways`: it sits in a deliberate horizontal scroller. */
  const clip = (el: Element, box: Box) => {
    let out = box; let sideways = false; let ellipsis = false;
    for (let e: Element | null = el; e && e !== document.body; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.textOverflow === 'ellipsis' || s.webkitLineClamp !== 'none') ellipsis = true;
      if (s.overflowX !== 'visible' || s.overflowY !== 'visible') {
        if (/auto|scroll/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 1) sideways = true;
        out = cut(out, toBox(e.getBoundingClientRect()));
      }
      if (s.position === 'fixed') break;
    }
    return { out, sideways, ellipsis };
  };
  const label = (el: Element, text: string) => `${el.closest('[data-name]')?.getAttribute('data-name') ?? el.tagName.toLowerCase()} "${text.trim().replace(/\s+/g, ' ').slice(0, 40)}"`;
  const bar = (el: Element, name: string, raw: Box): Item | null => {
    const { out, sideways, ellipsis } = clip(el, raw);
    if (!shown(out)) {
      if (!sideways && (raw.r <= 0 || raw.l >= W)) problems.add(`off screen: ${name}`);
      return null;
    }
    const layer = pinned(el);
    if (!sideways) {
      if (raw.l < -1 || raw.r > W + 1) { if (!ellipsis) problems.add(`outside the viewport (x ${Math.round(raw.l)}..${Math.round(raw.r)} of ${W}): ${name}`); }
      else if (!ellipsis && (out.l > raw.l + 1.5 || out.r < raw.r - 1.5)) problems.add(`cut off sideways: ${name}`);
    }
    if (layer && getComputedStyle(layer).position === 'fixed' && !around(el, (s, e) => /auto|scroll/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 1) && (raw.t < -1 || raw.b > H + 1)) problems.add(`outside the viewport (y ${Math.round(raw.t)}..${Math.round(raw.b)} of ${H}): ${name}`);
    return { el, owner: el.closest(CONTROL), name, box: out, layer };
  };

  const controls: Item[] = [];
  for (const el of root.querySelectorAll(CONTROL)) {
    if (!visible(el)) continue;
    const it = bar(el, label(el, el.getAttribute('aria-label') ?? el.textContent ?? ''), toBox(el.getBoundingClientRect()));
    if (it) controls.push(it);
  }
  // a label is one line of one text node
  const texts: Item[] = [];
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n.parentElement;
    if (!el || !n.textContent?.trim() || el.closest('script,style,option,textarea') || !visible(el)) continue;
    const range = document.createRange(); range.selectNodeContents(n);
    for (const r of range.getClientRects()) {
      if (r.width < 1) continue;
      // the line box is taller than the letters: compare its middle 70 %
      const pad = r.height * 0.15;
      const raw = { l: r.left, t: r.top + pad, r: r.right, b: r.bottom - pad };
      const it = bar(el, label(el, n.textContent), raw);
      if (!it) continue;
      texts.push(it);
      const own = it.owner && toBox(it.owner.getBoundingClientRect());
      if (own && getComputedStyle(it.owner!).display !== 'inline' && (it.box.l < own.l - 1 || it.box.r > own.r + 1 || it.box.t < own.t - 1 || it.box.b > own.b + 1)) problems.add(`text sticks out of its control: ${it.name}`);
    }
  }
  const clash = (a: Item, b: Item): boolean => {
    if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) return false;
    if (a.layer !== b.layer) {
      // a pinned bar covers what scrolls under it; at the end of the scroll nothing may stay hidden there
      const p = a.layer && b.layer ? null : (a.layer ?? b.layer);
      if (!p) return false;
      const r = p.getBoundingClientRect();
      if (((r.top + r.bottom) / 2 < H / 2 ? 'top' : 'bottom') !== edge) return false;
    }
    const c = cut(a.box, b.box);
    // an empty "?" place of the 3D tree may sit behind frosted glass (the tree's foot stands behind the panel by design): it is blurred away there
    const [place, other] = a.el.closest('.orn-place') ? [a, b] : [b, a];
    if (place.el.closest('.orn-place')) {
      const glass = around(other.el, (s) => s.backdropFilter !== 'none' && s.backdropFilter !== '');
      if (glass) { const g = toBox(glass.getBoundingClientRect()); if (g.l <= c.l && g.t <= c.t && g.r >= c.r && g.b >= c.b) return false; }
    }
    return c.r - c.l > 2 && c.b - c.t > 2;
  };
  const pairs = (xs: Item[], ys: Item[], same: boolean) => xs.forEach((x, i) => (same ? ys.slice(i + 1) : ys).forEach((y) => { if (clash(x, y)) problems.add(`overlap: ${x.name} / ${y.name}`); }));
  pairs(controls, controls, true);
  pairs(texts, texts, true);
  pairs(texts.filter((x) => !x.owner), controls, false);
  return [...problems];
}

async function settle(page: Page, pending = false) {
  await page.evaluate(() => document.fonts.ready);
  if (!pending) await page.waitForLoadState('networkidle');
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished.catch(() => {}))));
}
async function problems(page: Page): Promise<string[]> {
  const found: string[] = [];
  const wide = await page.evaluate(() => window.innerWidth); // a phone widens its layout to whatever sticks out, and pinned bars then sit below the screen
  if (wide > PHONE.width) found.push(`the page is ${wide} px wide on a ${PHONE.width} px phone`);
  for (const edge of ['top', 'bottom'] as const) {
    await page.evaluate((e) => { for (const x of [document.scrollingElement!, ...document.querySelectorAll('[role=dialog], [role=dialog] *')]) x.scrollTop = e === 'top' ? 0 : x.scrollHeight; }, edge);
    found.push(...await page.evaluate(measure, [edge, PHONE.width, PHONE.height] as Parameters<typeof measure>[0]));
  }
  return [...new Set(found)];
}

test('the gate itself sees an overlap, a label off screen and text wider than its button', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.setContent(`<meta name="viewport" content="width=device-width"><body style="margin:0"><button style="position:absolute;left:10px;top:10px;width:80px;height:40px">ok</button>
    <button data-name="twin" style="position:absolute;left:60px;top:20px;width:80px;height:40px">b</button>
    <p data-name="far" style="position:absolute;left:340px;top:100px;margin:0;white-space:nowrap">far too long</p>
    <button data-name="tight" style="position:absolute;left:10px;top:200px;width:30px;white-space:nowrap;padding:0;text-align:left">a very long label</button>
    <p style="position:absolute;top:300px;margin:0">fine</p></body>`);
  const found = (await problems(page)).join('\n');
  expect(found).toContain('overlap: button "ok" / twin "b"');
  expect(found).toMatch(/outside the viewport .*far "far too long"/);
  expect(found).toContain('text sticks out of its control: tight');
  expect(found).not.toContain('fine');
});

test('every route of the app is in the screen catalogue', () => {
  const routes = [...readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8').matchAll(/path: '(\/[^']*)'/g)].map((m) => m[1]!);
  expect(routes.length).toBeGreaterThan(35);
  expect(routes.filter((r) => !(r in ROUTES))).toEqual([]);
  const names = [...SCREENS, ...MORE_SCREENS].map((s) => s.name);
  expect(Object.values(ROUTES).filter((n) => !names.includes(n))).toEqual([]);
});
/** route -> the catalogue screen that shows it: a new route without a screen fails the test above. */
const ROUTES: Record<string, string> = {
  '/': 'splash', '/consent': 'consent', '/age': 'age', '/under-13': 'under-13', '/home': 'home-tree', '/create': 'create-question', '/g/:id': 'guess-name', '/board': 'board', '/store': 'store',
  '/tree/settings': 'tree-settings', '/workshop': 'workshop', '/trees': 'my-trees', '/portrait': 'portrait', '/qorbobo': 'santa-list', '/qorbobo/:id': 'santa-room', '/letters': 'letters', '/compat': 'compat-list', '/compat/:id': 'compat-question', '/guest-claim/:token': 'guest-claim', '/friends': 'friends-trees', '/find': 'find', '/spin': 'spin', '/tree/rounds': 'rounds',
  '/groups/:chatId/secrets': 'group-secrets', '/letters/link/new': 'link-letter-write', '/letters/link': 'link-letter-mine', '/letters/:id': 'letter-view', '/letter/new/:treeId': 'write-letter',
  '/profile': 'profile', '/region': 'region', '/achievements': 'achievements', '/tasks': 'tasks', '/wallet': 'wallet', '/promo': 'promo', '/send': 'send-points', '/refund': 'refund', '/pro': 'pro',
  '/transactions': 'transactions', '/settings': 'settings', '/data': 'data', '/devices': 'devices', '/help': 'help', '/about': 'about', '/blocked': 'blocked', '/ai': 'ai-hub', '/ai/new/:kind': 'ai-new', '/ai/job/:id': 'ai-job', '/ai/history': 'ai-history',
};

for (const lang of LANGS) {
  test.describe(`layout, ${lang}`, () => {
    test.use({ viewport: PHONE, reducedMotion: 'reduce' });
    for (const s of [...SCREENS, ...MORE_SCREENS, ...SHEETS.map((x): ShotScreen => ({ ...x, name: `sheet ${x.name}` }))]) test(s.name, async ({ page }) => {
      await chooseLook(page, 'dark', lang);
      await s.open(page);
      await settle(page, s.pending);
      await expect(page.locator('html')).toHaveAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
      expect(await problems(page)).toEqual([]);
    });
  });

  // idea 53: the "Katta" text setting (a larger root font size) must not break any screen; checked in Uzbek and Arabic (right to left)
  if (lang === 'uz' || lang === 'ar') test.describe(`layout, large text, ${lang}`, () => {
    test.use({ viewport: PHONE, reducedMotion: 'reduce' });
    for (const s of [...SCREENS, ...MORE_SCREENS, ...SHEETS.map((x): ShotScreen => ({ ...x, name: `sheet ${x.name}` }))]) test(s.name, async ({ page }) => {
      await chooseLook(page, 'dark', lang);
      await page.addInitScript(() => localStorage.setItem('archajon.text-size', 'large'));
      await s.open(page);
      await settle(page, s.pending);
      await expect(page.locator('html')).toHaveAttribute('data-text-size', 'large');
      expect(await problems(page)).toEqual([]);
    });
  });

  // motion on: the glowing 3D tree with its HTML name tags, ribbon and "?" places; the tree turns, so it is measured several times
  test.describe(`3D tree, ${lang}`, () => {
    test.use({ viewport: PHONE, reducedMotion: 'no-preference' });
    for (const name of ['home-empty', 'home-tree', 'guess-intro', 'guess-result', 'workshop', 'create-preview']) test(name, async ({ page }) => {
      await chooseLook(page, 'dark', lang);
      await [...SCREENS, ...MORE_SCREENS].find((s) => s.name === name)!.open(page);
      await page.evaluate(() => Promise.all([...document.querySelectorAll('.scene-in, .page-in')].flatMap((e) => e.getAnimations()).map((a) => a.finished.catch(() => {}))));
      const tree = page.getByTestId('tree').first();
      await expect(tree).toHaveAttribute('data-glow', '1'); // the gate must not pass on the flat tree
      await expect(tree.locator('canvas').first()).toBeVisible();
      for (let i = 0; i < 4; i++) { await page.waitForTimeout(700); expect.soft(await problems(page), `sample ${i + 1}`).toEqual([]); }
    });
  });
}
