import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { loadEnv } from 'vite';
import { assertBotUsername } from './build-guard.ts';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
// decision 88: the About page shows the commit the build came from (short sha); the package version only when git is not there
const sha = (() => { try { return execSync('git rev-parse --short HEAD', { cwd: fileURLToPath(new URL('.', import.meta.url)), stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return ''; } })();
const appVersion = process.env.VITE_APP_VERSION || sha || version;   // e2e builds pin it, so the screenshots do not change with every commit

// P0 2026-12-20: a production build without VITE_BOT_USERNAME ships empty t.me links; the build stops here instead (build-guard.ts)
export default defineConfig(({ mode }) => {
  assertBotUsername(mode, loadEnv(mode, fileURLToPath(new URL('.', import.meta.url)), 'VITE_'));
  return {
    plugins: [react(), tailwindcss()],
    // dev: the API runs on :8030 (services/api PORT_API); production serves /v1/* on the same origin
    server: { proxy: { '/v1': process.env.VITE_API_URL ?? 'http://127.0.0.1:8030' } },
    // the API serves the built app under /app/ (services/api MINIAPP_DIST_DIR); deploy builds set VITE_BASE=/app/
    base: process.env.VITE_BASE ?? '/',
    define: { __APP_VERSION__: JSON.stringify(appVersion) },
    // emptyOutDir off: the chunks of the last builds stay for tabs opened before a deploy (scripts/keep-assets.mjs prunes them);
    // the manifest lists what this build produced
    build: { target: 'es2022', emptyOutDir: false, manifest: true },
    test: { environment: 'jsdom', include: ['src/**/*.test.{ts,tsx}'], restoreMocks: true },
  };
});
