import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // dev: the API runs on :8030 (services/api PORT_API); production serves /v1/* on the same origin
  server: { proxy: { '/v1': process.env.VITE_API_URL ?? 'http://127.0.0.1:8030' } },
  // the API serves the built app under /admin/ (services/api ADMIN_DIST_DIR); deploy builds set VITE_BASE=/admin/
  base: process.env.VITE_BASE ?? '/',
  build: { target: 'es2022' },
  test: { environment: 'jsdom', include: ['src/**/*.test.{ts,tsx}'], restoreMocks: true, setupFiles: ['src/test/setup.ts'] },
});
