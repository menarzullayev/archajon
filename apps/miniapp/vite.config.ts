import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // dev: the API runs on :8030 (services/api PORT_API); production serves /v1/* on the same origin
  server: { proxy: { '/v1': process.env.VITE_API_URL ?? 'http://127.0.0.1:8030' } },
  // the API serves the built app under /app/ (services/api MINIAPP_DIST_DIR); deploy builds set VITE_BASE=/app/
  base: process.env.VITE_BASE ?? '/',
  define: { __APP_VERSION__: JSON.stringify(version) },
  build: { target: 'es2022' },
  test: { environment: 'jsdom', include: ['src/**/*.test.{ts,tsx}'], restoreMocks: true },
});
