import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Real Remotion render of a very short clip. Needs chrome-headless-shell; Remotion downloads it on first use
// (default cache under node_modules/.remotion). If it cannot be obtained, the test is skipped with the reason.
async function browserReady(): Promise<string | null> {
  try {
    const { ensureBrowser } = await import('@remotion/renderer');
    await ensureBrowser();
    return null;
  } catch (e) {
    return `chrome-headless-shell unavailable: ${(e as Error).message.slice(0, 200)}`;
  }
}

describe('remotion greeting render', () => {
  it('renders a real 15-frame h264 clip', { timeout: 300_000 }, async (ctx) => {
    const reason = await browserReady();
    if (reason) return ctx.skip(reason);
    const { bundleVideo } = await import('../src/bundle.js');
    const { renderMedia, selectComposition } = await import('@remotion/renderer');
    const serveUrl = await bundleVideo();
    const inputProps = { name: "Oyxon O'ktam", recipientKind: 'friend', language: 'uz' };
    const chromiumOptions = { gl: 'swangle' as const };
    const comp = await selectComposition({ serveUrl, id: 'Greeting', inputProps, chromiumOptions });
    expect([comp.width, comp.height, comp.fps, comp.durationInFrames]).toEqual([540, 960, 30, 180]);
    const dir = mkdtempSync(join(tmpdir(), 'archajon-render-'));
    const out = join(dir, 'clip.mp4');
    const t0 = performance.now();
    await renderMedia({
      composition: { ...comp, width: 270, height: 480, durationInFrames: 15 },
      serveUrl, codec: 'h264', outputLocation: out, inputProps, chromiumOptions,
    });
    const secs = (performance.now() - t0) / 1000;
    console.log(`remotion render: 15 frames 270x480 in ${secs.toFixed(1)} s (${(15 / secs).toFixed(2)} fps incl. browser start)`);
    expect(existsSync(out)).toBe(true);
    expect(statSync(out).size).toBeGreaterThan(1000);
    rmSync(dir, { recursive: true, force: true });
  });

  it('production port renders the full 540x960 6 s greeting (frames/s measured)', { timeout: 300_000 }, async (ctx) => {
    const reason = await browserReady();
    if (reason) return ctx.skip(reason);
    const { remotionGreeting } = await import('../src/render.js');
    const dir = mkdtempSync(join(tmpdir(), 'archajon-render-'));
    const out = join(dir, 'full.mp4');
    const port = remotionGreeting();
    const t0 = performance.now();
    const { frames, fps } = await port.render({ name: 'Aziza', recipientKind: 'friend', language: 'uz', outPath: out });
    const warm0 = performance.now();
    await port.render({ name: 'Rustam', recipientKind: 'teacher', language: 'ru', outPath: out }); // bundle cached
    const cold = (warm0 - t0) / 1000, warm = (performance.now() - warm0) / 1000;
    console.log(`remotion full render: ${frames} frames @${fps}fps: first call (bundle+render) ${cold.toFixed(1)} s, second ${warm.toFixed(1)} s = ${(frames / warm).toFixed(1)} frames/s`);
    expect([frames, fps]).toEqual([180, 30]);
    expect(readFileSync(out).subarray(4, 8).toString('latin1')).toBe('ftyp');
    expect(statSync(out).size).toBeGreaterThan(10_000);
    rmSync(dir, { recursive: true, force: true });
  });
});
