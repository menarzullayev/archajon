// docs/api/openapi.json -> src/api/schema.ts (types only; the runtime client is openapi-fetch in src/api/client.ts).
import { writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import openapiTS, { astToString } from 'openapi-typescript';

const root = new URL('../../../', import.meta.url);
export const OPENAPI_JSON = new URL('docs/api/openapi.json', root);
export const SCHEMA_TS = fileURLToPath(new URL('apps/miniapp/src/api/schema.ts', root));

export async function buildSchemaTs() {
  return '/* GENERATED from docs/api/openapi.json by scripts/gen-api.mjs. Do not edit. */\n' + astToString(await openapiTS(OPENAPI_JSON));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) writeFileSync(SCHEMA_TS, await buildSchemaTs());
