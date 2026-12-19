import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  reporter: 'list',
  // Splash (decision 45) would otherwise play a 2.8-3.2 s entrance on every page.goto and slow the suite down:
  // reduced motion opens /home as soon as boot is done. motion.spec overrides this with 'no-preference'.
  use: { trace: process.env.CI ? 'retain-on-failure' : 'off', baseURL: 'http://127.0.0.1:4173', reducedMotion: 'reduce', ...devices['Pixel 7'], locale: 'uz-UZ' },
  webServer: { env: { VITE_BOT_USERNAME: 'archajon_test_bot' }, command: 'pnpm build && pnpm preview --host 127.0.0.1 --port 4173 --strictPort', url: 'http://127.0.0.1:4173', reuseExistingServer: !process.env.CI, timeout: 120_000 },
});
