// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { entryOf, newBuildWaiting, runningEntry } from './freshBuild.ts';

const html = (entry: string) => `<!doctype html><script type="module" crossorigin src="/app/assets/${entry}"></script>`;
const serve = (body: string, ok = true) => (async () => new Response(body, { status: ok ? 200 : 503 })) as unknown as typeof fetch;

describe('a new build after a deploy', () => {
  it('reads the entry script from the page and from the server\'s index.html', () => {
    document.head.innerHTML = '<script type="module" src="https://x.test/app/assets/index-OLD123.js"></script>';
    expect(runningEntry()).toBe('/assets/index-OLD123.js');
    expect(entryOf(html('index-NEW456.js'))).toBe('/assets/index-NEW456.js');
  });
  it('a different entry on the server means a new build is waiting; the same one does not', async () => {
    expect(await newBuildWaiting(serve(html('index-NEW456.js')), '/app/', '/assets/index-OLD123.js')).toBe(true);
    expect(await newBuildWaiting(serve(html('index-OLD123.js')), '/app/', '/assets/index-OLD123.js')).toBe(false);
  });
  it('negative: offline, an error page, a page without an entry, or the dev server (no hashed entry) never reload', async () => {
    const offline = (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch;
    expect(await newBuildWaiting(offline, '/app/', '/assets/index-OLD123.js')).toBe(false);
    expect(await newBuildWaiting(serve(html('index-NEW456.js'), false), '/app/', '/assets/index-OLD123.js')).toBe(false);
    expect(await newBuildWaiting(serve('<html>maintenance</html>'), '/app/', '/assets/index-OLD123.js')).toBe(false);
    expect(await newBuildWaiting(serve(html('index-NEW456.js')), '/app/', null)).toBe(false);
  });
});
