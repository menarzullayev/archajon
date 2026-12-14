import { resolve } from 'node:path';

export const VIDEO_ENTRY = resolve(import.meta.dirname, '../../../apps/video/src/index.ts');

/** Bundles apps/video; the alias lets webpack resolve NodeNext-style `./x.js` imports to `./x.tsx`. */
export const bundleVideo = async () =>
  (await import('@remotion/bundler')).bundle({
    entryPoint: VIDEO_ENTRY,
    webpackOverride: (c) => ({ ...c, resolve: { ...c.resolve, extensionAlias: { '.js': ['.tsx', '.ts', '.js'] } } }),
  });
