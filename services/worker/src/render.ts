import { bundleVideo } from './bundle.js';
import type { GreetingPort } from './ports.js';

const COMPOSITION = 'Greeting';

/** Remotion greeting renderer. The bundle is built once per process; heavy deps are imported lazily. */
export function remotionGreeting(opts: { browserExecutable?: string | undefined; concurrency?: number } = {}): GreetingPort {
  let serveUrl: Promise<string> | undefined;
  return {
    async render({ name, recipientKind, language, outPath }) {
      const { renderMedia, selectComposition } = await import('@remotion/renderer');
      serveUrl ??= bundleVideo().catch((e) => { serveUrl = undefined; throw e; });
      const url = await serveUrl;
      const inputProps = { name, recipientKind, language };
      const browserExecutable = opts.browserExecutable ?? null;
      const chromiumOptions = { gl: 'swangle' as const };
      const composition = await selectComposition({ serveUrl: url, id: COMPOSITION, inputProps, browserExecutable, chromiumOptions });
      await renderMedia({
        composition, serveUrl: url, codec: 'h264', outputLocation: outPath, inputProps, browserExecutable, chromiumOptions,
        ...(opts.concurrency ? { concurrency: opts.concurrency } : {}),
      });
      return { frames: composition.durationInFrames, fps: composition.fps };
    },
  };
}
