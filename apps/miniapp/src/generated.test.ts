// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs scripts without types
import { SCHEMA_TS, buildSchemaTs } from '../scripts/gen-api.mjs';
// @ts-expect-error plain .mjs scripts without types
import { TOKENS_CSS, TOKENS_JSON, buildTokensCss } from '../scripts/gen-tokens.mjs';

const read = (f: string) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n');

describe('generated files do not drift from their sources', () => {
  it('src/styles/tokens.css equals docs/design/tokens.json (run `pnpm --filter @archajon/miniapp gen`)', () => {
    expect(read(TOKENS_CSS)).toBe(buildTokensCss(JSON.parse(read(TOKENS_JSON))));
  });
  it('src/api/schema.ts equals the types generated from docs/api/openapi.json (run `pnpm --filter @archajon/miniapp gen`)', async () => {
    expect(read(SCHEMA_TS)).toBe((await buildSchemaTs()).replace(/\r\n/g, '\n'));
  });
  it('tokens keep the brand: dark default, light variant, same keys in both, brand hexes present', () => {
    const t = JSON.parse(read(TOKENS_JSON));
    expect(Object.keys(t.color.light).sort()).toEqual(Object.keys(t.color.dark).sort());
    expect([t.color.dark.bg, t.color.dark.primary, t.color.dark.accent, t.color.dark.danger, t.color.dark.text]).toEqual(['#012727', '#157670', '#FDBB41', '#E4572E', '#DBF2F3']);
    expect(read(TOKENS_CSS)).toMatch(/:root,\n\[data-theme='dark'\]/);
  });
});
