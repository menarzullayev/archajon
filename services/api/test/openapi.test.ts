import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OPS, buildOpenApi } from '../src/openapi.ts';
import { makeEnv, type Env } from './helpers.ts';

const FILE = resolve(import.meta.dirname, '../../../docs/api/openapi.json');
const text = () => JSON.stringify(buildOpenApi(), null, 2) + '\n';
let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });

describe('OpenAPI document generated from the zod schemas', () => {
  if (process.env.UPDATE_OPENAPI) it('writes docs/api/openapi.json', () => { writeFileSync(FILE, text()); });

  it('the committed docs/api/openapi.json is exactly what the code generates (run `pnpm --filter @archajon/api openapi` after changing a schema)', () => {
    expect(readFileSync(FILE, 'utf8').replace(/\r\n/g, '\n')).toBe(text());
  });

  it('every route of the Hono app is documented and every documented operation exists (no drift either way)', () => {
    const live = env.app.routes.filter((r) => r.method !== 'ALL').map((r) => `${r.method.toLowerCase()} ${r.path}`).sort();
    const doc = OPS.map((o) => `${o.method} ${o.path}`).sort();
    expect([...new Set(live)]).toEqual(doc);
  });

  it('request schemas reach the document: strict bodies are closed objects, query fields are listed, security matches the auth kind', () => {
    const d = buildOpenApi() as { paths: Record<string, Record<string, any>> };
    const guess = d.paths['/v1/trees/{id}/guess']!['post'];
    expect(guess.requestBody.content['application/json'].schema.additionalProperties).toBe(false);
    expect(guess.requestBody.content['application/json'].schema.properties.answers.minItems).toBe(8);   // idea 1: 8 on a quick tree, 10 on the rest (checked per tree when scored)
    expect(guess.requestBody.content['application/json'].schema.properties.answers.maxItems).toBe(10);
    expect(d.paths['/v1/leaderboard']!['get'].parameters.map((p: any) => p.name).sort()).toEqual(['category', 'limit', 'period', 'region', 'scope']);
    expect(d.paths['/v1/leaderboard/places']!['get'].security).toEqual([{ bearer: [] }]);
    expect(d.paths['/v1/auth']!['post'].security).toEqual([]);
    expect(d.paths['/internal/trees/{id}']!['get'].security).toEqual([{ internalHmac: [] }]);
    expect(d.paths['/v1/me']!['get'].security).toEqual([{ bearer: [] }]);
    expect(d.paths['/v1/admin/reports']!['get']['x-staff-only']).toBe(true);
  });

  it('operationIds are unique', () => {
    const d = buildOpenApi() as { paths: Record<string, Record<string, any>> };
    const ids = Object.values(d.paths).flatMap((p) => Object.values(p).map((o: any) => o.operationId));
    expect(new Set(ids).size).toBe(ids.length);
  });
});
