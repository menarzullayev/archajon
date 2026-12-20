import { test, type CDPSession, type Page } from '@playwright/test';
import { SCREENS } from './screens.ts';

// Opening measurement (decision 88): run with PERF=1. Prints one JSON line per profile; numbers are milliseconds from navigation start.
// Profiles: "fast" (no throttling) and "slow-4g" (150 ms RTT, 1.6 Mbit/s down, CPU 4x slower). The mocked API answers at once: the numbers
// are the app's own cost (bundles, boot sequence, render), not the server's latency.
const PROFILES = {
  fast: null,
  'slow-4g': { latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8, cpuRate: 4 },
} as const;

async function throttle(page: Page, p: (typeof PROFILES)[keyof typeof PROFILES]): Promise<CDPSession> {
  const cdp = await page.context().newCDPSession(page);
  if (p) {
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: p.latency, downloadThroughput: p.downloadThroughput, uploadThroughput: p.uploadThroughput });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: p.cpuRate });
  }
  return cdp;
}

test.skip(!process.env.PERF, 'set PERF=1 to measure');
test.describe.configure({ mode: 'serial' });

for (const [name, profile] of Object.entries(PROFILES)) {
  test(`opening, ${name}`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.addInitScript(() => {
      const marks: Record<string, number> = {};
      (window as unknown as { __marks: Record<string, number> }).__marks = marks;
      const mark = (k: string) => { if (!(k in marks)) marks[k] = Math.round(performance.now()); };
      new MutationObserver(() => {
        if ((document.getElementById('root')?.childElementCount ?? 0) > 0) mark('rootRendered');
        if (document.querySelector('[data-name="splash.screen"]')) mark('splash');
        if (document.querySelector('[data-name="shell.tab-bar"]')) mark('tabBar');
        if (document.querySelector('[data-testid="tree"]')) mark('treeScene');
      }).observe(document, { childList: true, subtree: true });
      new PerformanceObserver((l) => { for (const e of l.getEntries()) mark(e.name === 'first-paint' ? 'firstPaint' : 'firstContentfulPaint'); }).observe({ type: 'paint', buffered: true });
    });
    await throttle(page, profile);
    const t0 = Date.now();
    await SCREENS.find((s) => s.name === 'home-tree')!.open(page);
    const wall = Date.now() - t0;
    const r = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
      const res = (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).map((e) => ({ name: e.name.replace(location.origin, ''), start: Math.round(e.startTime), end: Math.round(e.responseEnd), kB: Math.round((e.transferSize || e.encodedBodySize) / 1024) }));
      return { marks: (window as unknown as { __marks: Record<string, number> }).__marks, dcl: Math.round(nav.domContentLoadedEventEnd), load: Math.round(nav.loadEventEnd), res };
    });
    const big = r.res.filter((x) => x.kB >= 5 || /\/v1\//.test(x.name)).sort((a, b) => a.start - b.start);
    console.log(`PERF ${name} ${JSON.stringify({ wallMs: wall, marks: r.marks, domContentLoaded: r.dcl, load: r.load, requests: big })}`);
  });
}
