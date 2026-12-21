import { bundleVideo } from './bundle.js';
import type { CardPort, CardRequest, GreetingPort, PicturePort } from './ports.js';

const COMPOSITION = 'Greeting';

// One bundle of apps/video per process, shared by the greeting and the card renderers; heavy deps are imported lazily.
let bundled: Promise<string> | undefined;
const bundleOnce = () => (bundled ??= bundleVideo().catch((e) => { bundled = undefined; throw e; }));

/** Builds the video bundle now (the first card of a restarted worker would otherwise wait for it, about a minute). */
export const warmBundle = (): Promise<string> => bundleOnce();

/** Remotion greeting renderer. */
export function remotionGreeting(opts: { browserExecutable?: string | undefined; concurrency?: number } = {}): GreetingPort {
  return {
    async render({ name, recipientKind, language, outPath }) {
      const { renderMedia, selectComposition } = await import('@remotion/renderer');
      const url = await bundleOnce();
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

/** ARCHA.61: the chat card (a PNG still and a 6 s clip) from the Card and CardVideo compositions. */
export function remotionCard(opts: { browserExecutable?: string | undefined; concurrency?: number } = {}): CardPort {
  const common = async (id: 'Card' | 'CardVideo' | 'CardFonts' | 'CardPreview' | 'CardDesigns', r: { outPath: string }) => {
    const { selectComposition } = await import('@remotion/renderer');
    const { outPath: _o, ...inputProps } = r;
    const serveUrl = await bundleOnce();
    const browserExecutable = opts.browserExecutable ?? null;
    const chromiumOptions = { gl: 'swangle' as const };
    return { serveUrl, inputProps, browserExecutable, chromiumOptions, composition: await selectComposition({ serveUrl, id, inputProps, browserExecutable, chromiumOptions }) };
  };
  return {
    async still(r) {
      const { renderStill } = await import('@remotion/renderer');
      const c = await common('Card', r);
      await renderStill({ composition: c.composition, serveUrl: c.serveUrl, output: r.outPath, inputProps: c.inputProps, imageFormat: 'png', browserExecutable: c.browserExecutable, chromiumOptions: c.chromiumOptions });
    },
    async fonts(r) {
      const { renderStill } = await import('@remotion/renderer');
      const c = await common('CardFonts', r);
      await renderStill({ composition: c.composition, serveUrl: c.serveUrl, output: r.outPath, inputProps: c.inputProps, imageFormat: 'png', browserExecutable: c.browserExecutable, chromiumOptions: c.chromiumOptions });
    },
    async designs(r) {
      const { renderStill } = await import('@remotion/renderer');
      const c = await common('CardDesigns', r);
      await renderStill({ composition: c.composition, serveUrl: c.serveUrl, output: r.outPath, inputProps: c.inputProps, imageFormat: 'png', browserExecutable: c.browserExecutable, chromiumOptions: c.chromiumOptions });
    },
    async preview(r) {
      const { renderMedia } = await import('@remotion/renderer');
      const c = await common('CardPreview', r);
      // cheap on purpose: a sample is nobody's final picture (crf 40 = strong compression, no audio track)
      await renderMedia({ composition: c.composition, serveUrl: c.serveUrl, codec: 'h264', crf: 40, muted: true, outputLocation: r.outPath, inputProps: c.inputProps, browserExecutable: c.browserExecutable, chromiumOptions: c.chromiumOptions, ...(opts.concurrency ? { concurrency: opts.concurrency } : {}) });
      return { frames: c.composition.durationInFrames, fps: c.composition.fps };
    },
    async video(r) {
      const { renderMedia } = await import('@remotion/renderer');
      const c = await common('CardVideo', r);
      await renderMedia({ composition: c.composition, serveUrl: c.serveUrl, codec: 'h264', outputLocation: r.outPath, inputProps: c.inputProps, browserExecutable: c.browserExecutable, chromiumOptions: c.chromiumOptions, ...(opts.concurrency ? { concurrency: opts.concurrency } : {}) });
      return { frames: c.composition.durationInFrames, fps: c.composition.fps };
    },
  };
}

/** idea 2+3: the owner's result picture as a PNG still (Remotion composition ResultPicture, apps/video). */
export function remotionPicture(opts: { browserExecutable?: string | undefined } = {}): PicturePort {
  return {
    async render({ outPath, ...inputProps }) {
      const { renderStill, selectComposition } = await import('@remotion/renderer');
      const serveUrl = await bundleOnce();
      const browserExecutable = opts.browserExecutable ?? null;
      const chromiumOptions = { gl: 'swangle' as const };
      const composition = await selectComposition({ serveUrl, id: 'ResultPicture', inputProps, browserExecutable, chromiumOptions });
      await renderStill({ composition, serveUrl, output: outPath, inputProps, imageFormat: 'png', browserExecutable, chromiumOptions });
    },
  };
}
