import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  reporter: 'list',
  use: { trace: process.env.CI ? 'retain-on-failure' : 'off', baseURL: 'http://127.0.0.1:4173', ...devices['Desktop Chrome'], locale: 'uz-UZ' },
  webServer: { env: { VITE_TG_OIDC_CLIENT_ID: '123456' }, command: 'pnpm build && pnpm preview --host 127.0.0.1 --port 4173 --strictPort', url: 'http://127.0.0.1:4173', reuseExistingServer: !process.env.CI, timeout: 120_000 },
});
