import { expect, test, type Page } from '@playwright/test';
import { LOOKS, LOOK_CATEGORIES, LOOK_DEFAULTS, lookCatalogPrice, lookItemId, ownsLook, type LookSelection } from '@archajon/shared/looks';
import { LOOK_PRICES } from '@archajon/shared/prices';
import { AUTH, TREE, launchHash, mockApi, onboarded } from './harness.ts';

// Owner decisions 30, 31: "Archa ustaxonasi" — a live 3D preview above, the look catalogue (theme / sky / star / icons) below.
// Try-on changes the preview without a request; an owned look is applied with PUT /v1/me/look; a paid one is bought with Stars
// (Telegram invoice) or points and then applied. The screen opens from Settings and by a 600 ms long press on the home tree.

const catalog = (owned: ReadonlySet<string>, pro: boolean, friends = 0) => LOOK_CATEGORIES.flatMap((category) => LOOKS[category].map((i) => {
  const price = lookCatalogPrice(i.tier);
  return { category, id: i.id, itemId: lookItemId(category, i.id), tier: i.tier, stars: price.stars, points: price.points, owned: ownsLook([...owned], pro, category, i.id, friends), friends: i.friends ?? null };
}));

const ME = { id: 7, firstName: 'Anvar', username: 'anvar', region: 'samarqand', languageCode: 'uz', timezone: 'Asia/Tashkent', hasTree: true };

/** The mocked Telegram app answers web_app_open_invoice with invoice_closed(paid), like the real client does. */
async function payThroughTelegram(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { TelegramWebviewProxy: unknown }).TelegramWebviewProxy = {
      postEvent(name: string, data: string) {
        if (name !== 'web_app_open_invoice') return;
        const { slug } = JSON.parse(data) as { slug: string };
        setTimeout(() => window.dispatchEvent(new MessageEvent('message', { source: window, data: JSON.stringify({ eventType: 'invoice_closed', eventData: { slug, status: 'paid' } }) })), 30);
      },
    };
  });
}

async function openFromSettings(page: Page) {
  await page.goto(`/${launchHash()}`);
  await page.getByTestId('tree').waitFor();
  await page.locator('nav a').nth(4).click();
  await page.locator('main').getByRole('button', { name: /^Til/ }).click();
  await page.locator('main').getByRole('button', { name: /^Archa ustaxonasi/ }).click();
  await expect(page.getByTestId('workshop-preview')).toBeVisible();
}

test.beforeEach(async ({ page }) => { await onboarded(page); });

test('from Settings: tabs and badges, try-on changes the preview, buy with points and apply; home tree takes the look', async ({ page }) => {
  const owned = new Set<string>();
  const next: LookSelection = { ...LOOK_DEFAULTS, star: 'crystal' };
  let saved: LookSelection = { ...LOOK_DEFAULTS };
  const seen = await mockApi(page, {
    ...AUTH,
    'GET /v1/trees/me': { json: TREE },
    'GET /v1/me': () => ({ json: { ...ME, look: saved } }),
    'GET /v1/me/balance': { json: { balance: 20 } },
    'GET /v1/stats': { json: { players: 12480, days: 13 } },
    'GET /v1/feed/recent': { json: { events: [] } },
    'GET /v1/looks': () => ({ json: { items: catalog(owned, false), look: saved, pro: false } }),
    'PUT /v1/me/look': () => { saved = next; return { json: { look: saved } }; },
    'POST /v1/looks/buy-with-points': () => { owned.add('look_star_crystal'); return { json: { charged: LOOK_PRICES.rare.points, balance: 8, duplicate: false } }; },
  });
  await openFromSettings(page);
  await expect(page.getByRole('heading', { name: 'Archa ustaxonasi' })).toBeVisible();
  for (const name of ['Mavzu', 'Osmon', 'Yulduz', 'Ikonkalar']) await expect(page.getByRole('tab', { name })).toBeVisible();
  await expect(page.getByTestId('look-badge-theme-night')).toContainText('Bepul');
  await expect(page.getByTestId('look-badge-theme-aurora')).toContainText('⭐25 yoki 6 ball');
  await expect(page.getByTestId('look-badge-theme-clay')).toContainText('Noyob: ⭐50 yoki 12 ball');
  await expect(page.getByTestId('look-theme-aurora').getByTestId('look-lock')).toBeVisible();
  await expect(page.getByTestId('look-bundle')).toContainText('Hammasi: ⭐149 yoki 36 ball');

  await page.getByRole('tab', { name: 'Yulduz' }).click();
  await page.getByTestId('look-star-crystal').click();
  await expect(page.getByTestId('workshop-preview')).toHaveAttribute('data-preview-star', 'crystal');
  await expect(page.getByTestId('look-buy-stars')).toContainText('⭐ 50 bilan olish');
  await expect(page.getByTestId('look-buy-points')).toContainText('🪙 12 ball bilan');
  expect(seen.posts.filter((p) => p.path !== '/v1/auth')).toEqual([]); // try-on sends nothing

  await page.getByTestId('look-buy-points').click();
  await expect(page.getByText("Ko'rinish qo'llandi").first()).toBeVisible();
  expect(seen.posts.find((p) => p.path === '/v1/looks/buy-with-points')!.body).toEqual({ item: 'look_star_crystal' });
  expect(seen.posts.find((p) => p.path === '/v1/me/look')!.body).toEqual(next);
  await expect(page.getByTestId('look-apply')).toBeVisible();
  await expect(page.getByTestId('workshop-preview')).toHaveAttribute('data-preview-star', 'crystal');

  // the next open reads the saved look from /v1/me and the home tree uses it
  await page.reload();
  await expect(page.getByTestId('tree')).toHaveAttribute('data-star', 'crystal');
});

test('a paid star bought with Stars: invoice link through openInvoice, refetch, then apply', async ({ page }) => {
  await payThroughTelegram(page);
  const owned = new Set<string>();
  const next: LookSelection = { ...LOOK_DEFAULTS, star: 'beacon' };
  const seen = await mockApi(page, {
    ...AUTH,
    'GET /v1/trees/me': { json: TREE },
    'GET /v1/me': { json: { ...ME, look: LOOK_DEFAULTS } },
    'GET /v1/me/balance': { json: { balance: 20 } },
    'GET /v1/stats': { json: { players: 12480, days: 13 } },
    'GET /v1/feed/recent': { json: { events: [] } },
    'GET /v1/looks': () => ({ json: { items: catalog(owned, false), look: LOOK_DEFAULTS, pro: false } }),
    'PUT /v1/me/look': { json: { look: next } },
    'POST /v1/looks/invoice': () => { owned.add('look_star_beacon'); return { status: 201, json: { invoiceId: 'inv1', link: 'https://t.me/$AbCdEf123', stars: 25, expiresAt: '2030-01-01T00:00:00Z' } }; },
  });
  await openFromSettings(page);
  await page.getByRole('tab', { name: 'Yulduz' }).click();
  await page.getByTestId('look-star-beacon').click();
  await page.getByTestId('look-buy-stars').click();
  await expect(page.getByText("To'lov qabul qilindi").first()).toBeVisible();
  await expect(page.getByText("Ko'rinish qo'llandi").first()).toBeVisible();
  expect(seen.posts.find((p) => p.path === '/v1/looks/invoice')!.body).toEqual({ item: 'look_star_beacon' });
  expect(seen.posts.find((p) => p.path === '/v1/me/look')!.body).toEqual(next);
  await expect(page.getByTestId('look-apply')).toBeVisible();
  await expect(page.getByTestId('look-badge-star-beacon')).toContainText('Senda bor');
});

test('a 600 ms long press on the home tree opens the workshop; a short tap does not', async ({ page }) => {
  await mockApi(page, {
    ...AUTH,
    'GET /v1/trees/me': { json: TREE },
    'GET /v1/me': { json: { ...ME, look: LOOK_DEFAULTS } },
    'GET /v1/me/balance': { json: { balance: 20 } },
    'GET /v1/stats': { json: { players: 12480, days: 13 } },
    'GET /v1/feed/recent': { json: { events: [] } },
    'GET /v1/looks': { json: { items: catalog(new Set(['look_star_beacon']), false), look: LOOK_DEFAULTS, pro: false } },
  });
  await page.goto(`/${launchHash()}`);
  await page.getByTestId('tree').waitFor();
  const box = await page.getByTestId('tree').boundingBox();
  expect(box).not.toBeNull();
  const x = box!.x + box!.width * 0.15;
  const y = box!.y + box!.height * 0.8;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(200);
  await page.mouse.up();
  await page.waitForTimeout(150);
  await expect(page.getByTestId('workshop-preview')).toHaveCount(0);
  await expect(page.getByTestId('tree')).toBeVisible();

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  await expect(page.getByTestId('workshop-preview')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Archa ustaxonasi' })).toBeVisible();
});

test('idea 46: trying on the light look shows the daylight scene at once, the night look the night', async ({ page }) => {
  await mockApi(page, {
    ...AUTH, 'GET /v1/trees/me': { json: TREE }, 'GET /v1/me': { json: { ...ME, look: LOOK_DEFAULTS } }, 'GET /v1/me/balance': { json: { balance: 20 } },
    'GET /v1/stats': { json: { players: 12480, days: 13 } }, 'GET /v1/feed/recent': { json: { events: [] } },
    'GET /v1/looks': { json: { items: catalog(new Set(), false), look: LOOK_DEFAULTS, pro: false } },
  });
  await openFromSettings(page);
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-daylight', 'night');
  await page.getByTestId('look-theme-light').click();
  await expect(html).toHaveAttribute('data-daylight', 'day');
  await expect(html).toHaveAttribute('data-theme', 'light');
  await expect(page.getByTestId('workshop-preview').getByTestId('tree')).toHaveAttribute('data-daylight', 'day');
  await page.getByTestId('look-theme-night').click();
  await expect(html).toHaveAttribute('data-daylight', 'night');
});
